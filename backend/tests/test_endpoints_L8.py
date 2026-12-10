"""
Endpoint tests for the Who Eats Whom backend (FastAPI) -- Layer 8: Cache behavior (Redis).

  Layer 8: Cache Behavior
    RedisCache class (backend/cache.py)
    cached_response() (backend/main.py)
    GET /api/v1/species                (cached, key "v{version}:species:{limit}:{offset}")
    GET /api/v1/food-web/summary       (cached, key "v{version}:summary:flat")

Conventions used throughout this file:
  * Tests use the real Redis (REDIS_URL), the real Postgres and the real Neo4j.
    The only stand-in is the small Producer class in the cached_response tests,
    which returns a fixed value and counts how often it is called. If a service the test needs is not configured, or Redis cannot be reached, the test is skipped and says why.
  * Redis is not read-only here. These tests have to put things in the cache to
    prove how it behaves, so they write, but only in two safe ways:
      - The RedisCache and cached_response tests use throwaway keys that start
        with "wew-test:L8:" and are deleted when the test ends.
      - The endpoint tests may delete or overwrite the one cache key the endpoint
        uses (for example "v..:summary:flat") and delete it again at the end.
        That key is only a copy of data that the endpoint rebuilds on the next
        request, so nothing is lost.
    Postgres and Neo4j are never written to.
  * The RedisCache methods are async, so the tests run them with asyncio.run()
    and do not need pytest-asyncio.
  * Test names follow the plain-English test IDs, e.g. test_L8_005_...
    covers test case L8-005.

Not tested (the real data / the setup cannot support them):
  L8-019, L8-023, L8-028, L8-029 and L8-030 (only one ETL version exists locally,
  so separate entries per version cannot be shown), L8-022 and L8-027 (the
  endpoints ask Postgres which version to use BEFORE they look in the cache, so
  with Postgres down the answer is a 503, not the cached data; see the note at
  the end of this file).

Differences from the plain-English cases:
  * L8-025 does not count database calls. It writes a made-up answer
    (interactions -1, taxa -2, locations -3) into the summary cache key. If the
    endpoint returns exactly that, the answer can only have come from Redis,
    because neither database could have produced those numbers.
  * L8-026 does the same thing with Neo4j switched off.
  * L8-031 caches a summary with three fields (interactions, taxa, locations)
    plus some nested data, because the summary no longer returns "edges".
  * L8-018 uses limit=3 so that the entries it creates are easy to tell apart.
  * L8-009 accepts both outcomes the plain-English case allows (None, or a
    json.JSONDecodeError).

Run all tests - python -m pytest backend/tests/ -v
Run one test - python -m pytest backend/tests/test_endpoints_L8.py::{name of the test} -v
"""
import asyncio
import json
import time
import uuid

import pytest
import redis

from fastapi.testclient import TestClient

import backend.main as main_module
from backend.main import app, cached_response, RedisCache


# The real service settings, read once when this file is imported (before any
# test patches anything). None means the variable is not set.
REAL_REDIS_URL = main_module.REDIS_URL
REAL_POSTGRES_DSN = main_module.POSTGRES_DSN
REAL_NEO4J = {
  "uri": main_module.NEO4J_URI,
  "user": main_module.NEO4J_USER,
  "password": main_module.NEO4J_PASSWORD,
}

SPECIES_URL = "/api/v1/species"
SUMMARY_URL = "/api/v1/food-web/summary"

# Every throwaway key made by these tests starts with this.
KEY_PREFIX = "wew-test:L8:"

# The numbers the summary endpoint can never return from the real databases.
IMPOSSIBLE_SUMMARY = {"interactions": -1, "taxa": -2, "locations": -3}


# ---------- Helpers ----------

def require_redis():
  """Skip the test unless REDIS_URL is set and the Redis server answers."""
  if not REAL_REDIS_URL:
    pytest.skip("REDIS_URL must be set; start Redis and export the env var")
  try:
    raw_redis().ping()
  except redis.exceptions.RedisError:
    pytest.skip("Redis is set in REDIS_URL but does not answer; start Redis")


def require_real_services():
  """Skip the test unless Redis, Postgres and Neo4j are all available."""
  require_redis()
  if not REAL_POSTGRES_DSN or not all(REAL_NEO4J.values()):
    pytest.skip(
      "POSTGRES_DSN, NEO4J_URI, NEO4J_USER and NEO4J_PASSWORD must be set; "
      "start the services and export the env vars"
    )


def raw_redis():
  """A plain Redis connection used only to look inside Redis (ttl, exists, set)."""
  return redis.Redis.from_url(REAL_REDIS_URL, decode_responses=True)


@pytest.fixture()
def key():
  """
  A unique throwaway Redis key for one test. Skips the test if Redis is not
  available, and deletes the key afterwards.
  """
  require_redis()
  name = f"{KEY_PREFIX}{uuid.uuid4().hex}"
  yield name
  raw_redis().delete(name)


@pytest.fixture()
def client():
  """
  A fresh start of the real app (real Postgres, Neo4j and Redis) for each test
  that uses it. Skips the test if a service is not available.

  It is not shared between tests because some tests here start the app again
  with a service switched off, which replaces the connections kept in app.state.
  """
  require_real_services()
  with TestClient(app) as test_client:
    yield test_client


def with_cache(scenario):
  """
  Run `async def scenario(cache)` with a RedisCache connected to the real Redis
  and close the cache afterwards. Returns whatever the scenario returns.
  """
  async def runner():
    cache = RedisCache(REAL_REDIS_URL)
    try:
      return await scenario(cache)
    finally:
      await cache.close()

  return asyncio.run(runner())


def current_version(client):
  """The ETL version name the endpoints use by default (read from /species)."""
  response = client.get(SPECIES_URL, params={"limit": 1})
  assert response.status_code == 200
  return response.json()["etl_version"]


def species_key(version, limit, offset):
  """The Redis key /api/v1/species stores its answer under."""
  return f"v{version}:species:{limit}:{offset}"


def summary_key(version):
  """The Redis key /api/v1/food-web/summary stores its answer under."""
  return f"v{version}:summary:flat"


# ---------- RedisCache class ----------

def test_L8_001_null_url_creates_no_client():
  """L8-001: RedisCache(None) has no client, so no connection is attempted"""
  cache = RedisCache(None)

  assert cache.client is None


def test_L8_002_get_json_returns_none_without_client():
  """L8-002: get_json on a cache with no client returns None, no crash"""
  cache = RedisCache(None)

  assert asyncio.run(cache.get_json("any-key")) is None


def test_L8_003_set_json_is_a_no_op_without_client():
  """L8-003: set_json on a cache with no client returns without error"""
  cache = RedisCache(None)

  assert asyncio.run(cache.set_json("any-key", {"data": 1})) is None


def test_L8_004_get_json_returns_none_for_missing_key(key):
  """L8-004: a key that does not exist gives None, not {}, "" or 0"""
  async def scenario(cache):
    return await cache.get_json(key)

  result = with_cache(scenario)

  assert result is None


def test_L8_005_set_then_get_returns_identical_data(key):
  """L8-005: what set_json stores is exactly what get_json returns"""
  data = {"a": 1, "b": [1, 2, 3]}

  async def scenario(cache):
    await cache.set_json(key, data)
    return await cache.get_json(key)

  assert with_cache(scenario) == data


def test_L8_006_set_json_stores_the_ttl(key):
  """L8-006: set_json with ttl_seconds=10 gives the key a TTL of about 10 seconds"""
  async def scenario(cache):
    await cache.set_json(key, {"data": 1}, ttl_seconds=10)

  with_cache(scenario)
  ttl = raw_redis().ttl(key)

  assert 8 <= ttl <= 10


def test_L8_007_key_expires_after_ttl(key):
  """L8-007: after the TTL passes, get_json returns None"""
  async def store(cache):
    await cache.set_json(key, {"data": 1}, ttl_seconds=1)

  with_cache(store)
  time.sleep(2)

  async def read(cache):
    return await cache.get_json(key)

  assert with_cache(read) is None


def test_L8_008_set_json_overwrites_the_same_key(key):
  """L8-008: a second set_json on the same key replaces the first value"""
  async def scenario(cache):
    await cache.set_json(key, {"v": 1})
    await cache.set_json(key, {"v": 2})
    return await cache.get_json(key)

  assert with_cache(scenario) == {"v": 2}


def test_L8_009_get_json_handles_corrupted_json(key):
  """L8-009: invalid JSON in Redis gives None or a JSONDecodeError, nothing worse"""
  raw_redis().set(key, "{this is not valid json")

  async def scenario(cache):
    return await cache.get_json(key)

  try:
    result = with_cache(scenario)
  except json.JSONDecodeError:
    return  # allowed: the error is a clear, catchable one

  assert result is None


def test_L8_010_close_without_client_does_not_crash():
  """L8-010: close() on a cache with no client returns without error"""
  cache = RedisCache(None)

  assert asyncio.run(cache.close()) is None


def test_L8_011_close_with_client_closes_cleanly(key):
  """L8-011: close() on a connected cache works and keeps the stored data"""
  async def scenario():
    cache = RedisCache(REAL_REDIS_URL)
    await cache.set_json(key, {"data": 1})
    await cache.close()

  asyncio.run(scenario())

  # Closing only ends the connection. The value must still be in Redis.
  assert json.loads(raw_redis().get(key)) == {"data": 1}


# ---------- cached_response() ----------

class Producer:
  """A producer function that counts how many times it was called."""

  def __init__(self, payload):
    self.payload = payload
    self.calls = 0

  async def __call__(self):
    self.calls += 1
    return self.payload


def test_L8_012_cache_miss_calls_the_producer_once(key):
  """L8-012: on a miss, the producer runs exactly once and its result is returned"""
  producer = Producer({"made": "by producer"})

  async def scenario(cache):
    return await cached_response(cache, key, producer)

  result = with_cache(scenario)

  assert producer.calls == 1
  assert result == {"made": "by producer"}


def test_L8_013_cache_hit_does_not_call_the_producer(key):
  """L8-013: on a hit, the producer never runs and the cached value is returned"""
  raw_redis().set(key, json.dumps({"from": "cache"}))
  producer = Producer({"from": "producer"})

  async def scenario(cache):
    return await cached_response(cache, key, producer)

  result = with_cache(scenario)

  assert producer.calls == 0
  assert result == {"from": "cache"}


def test_L8_014_miss_stores_the_result_in_redis(key):
  """L8-014: after a miss, the producer's result can be read back with get_json"""
  producer = Producer({"stored": True})

  async def scenario(cache):
    await cached_response(cache, key, producer)
    return await cache.get_json(key)

  assert with_cache(scenario) == {"stored": True}


def test_L8_015_default_ttl_is_300_seconds(key):
  """L8-015: without a ttl argument the key is stored for 300 seconds"""
  producer = Producer({"data": 1})

  async def scenario(cache):
    await cached_response(cache, key, producer)

  with_cache(scenario)
  ttl = raw_redis().ttl(key)

  assert main_module.DEFAULT_CACHE_TTL == 300
  assert 295 <= ttl <= 300


def test_L8_016_custom_ttl_is_passed_to_redis(key):
  """L8-016: cached_response with ttl=60 stores the key for 60 seconds"""
  producer = Producer({"data": 1})

  async def scenario(cache):
    await cached_response(cache, key, producer, ttl=60)

  with_cache(scenario)
  ttl = raw_redis().ttl(key)

  assert 55 <= ttl <= 60


def test_L8_017_without_redis_the_producer_is_still_called():
  """L8-017: with no Redis configured, the producer runs and its result is returned"""
  cache = RedisCache(None)
  producer = Producer({"data": 1})

  result = asyncio.run(cached_response(cache, "any-key", producer))

  assert producer.calls == 1
  assert result == {"data": 1}


# ---------- GET /api/v1/species cache ----------

def test_L8_018_species_key_includes_version_and_pagination(client):
  """L8-018: different offsets are cached as separate entries, named with the version"""
  first = client.get(SPECIES_URL, params={"limit": 3, "offset": 0})
  second = client.get(SPECIES_URL, params={"limit": 3, "offset": 3})
  assert first.status_code == 200
  assert second.status_code == 200
  version = first.json()["etl_version"]

  raw = raw_redis()
  cached_first = raw.get(species_key(version, 3, 0))
  cached_second = raw.get(species_key(version, 3, 3))

  assert cached_first is not None
  assert cached_second is not None
  assert json.loads(cached_first) == first.json()
  assert json.loads(cached_second) == second.json()
  assert json.loads(cached_first) != json.loads(cached_second)


def test_L8_020_same_species_request_twice_gives_the_same_answer(client):
  """L8-020: two identical requests within the TTL both return 200 and the same data"""
  first = client.get(SPECIES_URL, params={"limit": 3, "offset": 0})
  second = client.get(SPECIES_URL, params={"limit": 3, "offset": 0})

  assert first.status_code == 200
  assert second.status_code == 200
  assert first.json() == second.json()


def test_L8_021_species_cache_miss_falls_back_to_the_databases(client):
  """L8-021: with that key removed from Redis, /species still returns real data"""
  version = current_version(client)
  raw = raw_redis()
  raw.delete(species_key(version, 3, 0))

  response = client.get(SPECIES_URL, params={"limit": 3, "offset": 0})

  assert response.status_code == 200
  body = response.json()
  assert body["etl_version"] == version
  assert len(body["results"]) == 3
  # The miss was filled in again.
  assert raw.exists(species_key(version, 3, 0)) == 1


# ---------- GET /api/v1/food-web/summary cache ----------

def test_L8_024_summary_cache_miss_fills_in_both_databases(client):
  """L8-024: with the key removed, the summary has Postgres locations and Neo4j counts"""
  version = current_version(client)
  raw = raw_redis()
  raw.delete(summary_key(version))

  response = client.get(SUMMARY_URL)

  assert response.status_code == 200
  body = response.json()
  assert body["locations"] > 0  # comes from Postgres
  assert body["interactions"] > 0  # comes from Neo4j
  assert body["taxa"] > 0  # comes from Neo4j
  assert json.loads(raw.get(summary_key(version))) == body


def test_L8_025_summary_cache_hit_is_served_from_redis(client):
  """L8-025: a value placed in the summary key is returned, so neither database was asked"""
  version = current_version(client)
  raw = raw_redis()
  raw.set(summary_key(version), json.dumps(IMPOSSIBLE_SUMMARY), ex=60)

  try:
    response = client.get(SUMMARY_URL)
  finally:
    raw.delete(summary_key(version))

  assert response.status_code == 200
  assert response.json() == IMPOSSIBLE_SUMMARY


def test_L8_026_summary_cache_hit_works_after_neo4j_goes_down(client, monkeypatch):
  """L8-026: with Neo4j switched off, the cached summary is still returned"""
  version = current_version(client)
  raw = raw_redis()
  raw.set(summary_key(version), json.dumps(IMPOSSIBLE_SUMMARY), ex=60)

  # Start the real app again with Neo4j "not configured". Postgres and Redis stay real.
  monkeypatch.setattr("backend.main.NEO4J_URI", None)
  monkeypatch.setattr("backend.main.NEO4J_USER", None)
  monkeypatch.setattr("backend.main.NEO4J_PASSWORD", None)

  try:
    with TestClient(app) as no_neo4j_client:
      response = no_neo4j_client.get(SUMMARY_URL)
  finally:
    raw.delete(summary_key(version))

  assert response.status_code == 200
  assert response.json() == IMPOSSIBLE_SUMMARY


# ---------- Cache invalidation and stale data ----------

def test_L8_031_cache_keeps_nested_json_without_loss(key):
  """L8-031: a summary-shaped value with nested data comes back with the same types"""
  data = {
    "interactions": 3890,
    "taxa": 4753,
    "locations": 106,
    "nested": {"list": [1, 2.5, None, True, "text"], "empty": {}, "unicode": "Pandión"},
  }

  async def scenario(cache):
    await cache.set_json(key, data)
    return await cache.get_json(key)

  result = with_cache(scenario)

  assert result == data
  assert type(result["interactions"]) is int
  assert type(result["nested"]["list"][1]) is float
  assert result["nested"]["list"][2] is None
  assert result["nested"]["list"][3] is True


# Note for the team (about L8-022 and L8-027): in the copy of main.py I was given,
# both /species and /food-web/summary first ask Postgres which ETL version to use
# (resolve_etl_version_id) and only then look in Redis. So a warm cache does not
# help when Postgres is down: the answer is a 503. If the cache is meant to survive a
# Postgres outage, the cache lookup would need to happen before that call.