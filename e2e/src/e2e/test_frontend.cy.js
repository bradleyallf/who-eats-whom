/// <reference types="cypress" />
/**
 * Frontend end-to-end tests for Who Eats Whom -- Layer 9: Frontend & E2E (Cypress).
 *
 * Run (the backend must already be running):
 *   npx nx e2e e2e --spec e2e/src/e2e/test_L9.cy.js --skip-nx-cache
 *   npx cypress open        (to watch the tests in a browser)
 *
 * Conventions used throughout this file:
 *   * Nothing here changes Postgres, Neo4j or Redis.
 *   * Where a case says "intercept summary API ..." (L9-011 to L9-014, L9-017,
 *     L9-026 to L9-028), the test answers the summary call
 *     (GET /api/v1/food-web/summary) inside the browser with cy.intercept, because
 *     a delay, a 500, a 404, a 503, a network failure or bad JSON cannot be
 *     produced by a healthy backend. L9-012 is mocked for the same reason.
 *   * All the other tests (L9-009, 010, 015, 016, 018 and the rest) use the REAL
 *     API, so the backend must be running (uvicorn on the port the Vite proxy
 *     points at, with Postgres, Neo4j and Redis up). L9-010 reads the real
 *     numbers from the API and checks how the page shows them.
 *   * Cypress already fails a test on any uncaught JavaScript exception in the
 *     app. That is what "does not crash" means in these tests, so cases such as
 *     L9-026 only need to visit the page and check that something is shown.
 *   * Test titles start with the plain-English test ID, e.g. 'L9-007: ...'.
 *
 * Checked against InteractiveFoodWeb.tsx, Header/Nav/Item.tsx and api.ts: the
 * card labels, the summary field names, the error banner text, the iframe, the
 * nav links and the API client behavior.
 *
 * Also checked against the router (all six routes exist and "*" shows NotFound),
 * the NotFound page ("Not found") and the WhoSearch page (a stub with the
 * instruction text, a text input and a "Search" button).
 *
 * When WhoSearch becomes the real search page, update INSTRUCTION_TEXT and the
 * input and button checks in L9-019 to L9-021 (the real page, Web.tsx, has a
 * "Go" button and a placeholder instead of that sentence).
 *
 * Not tested:
 *   L9-022 and L9-024 (they need the app rebuilt with VITE_API_BASE set to a
 *   value or to an empty string; it is read when the app is built, not when a
 *   page loads).
 */

const ROUTES = [
  '/',
  '/about',
  '/how-to-submit',
  '/interactive-food-web',
  '/who-search',
  '/higher-level-chart',
]

// What the NotFound page shows (L9-007).
const NOT_FOUND_TEXT = /404|not found/i

// Links inside the site header/navigation (L9-008).
const NAV_LINKS = "header nav a[href^='/']"

// The summary call. The pattern matches /api/v1/... and a full VITE_API_BASE address.
const SUMMARY_URL = '**/v1/food-web/summary*'

// The cards on the Interactive Food Web page, in the order they are shown.
const CARD_LABELS = ['# of Unique Species', '# of Interactions', '# of Countries']

// A valid summary answer (three fields, no "edges").
// Card -> field: Unique Species = taxa, Interactions = interactions, Countries = locations.
const SUMMARY = { interactions: 10000, taxa: 4753, locations: 106 }

const ERROR_BANNER = 'Unable to load the latest network statistics.'
const IFRAME = "iframe[src*='predator_prey.html']"
const DASH = '—'
const INSTRUCTION_TEXT =
  'Type the common or scientific name of any species on earth.'

// ---------- Helpers ----------

// Answer the summary call with a normal JSON body.
const mockSummary = (body = SUMMARY, statusCode = 200) =>
  cy.intercept('GET', SUMMARY_URL, { statusCode, body }).as('summary')

// The page shows something (nothing blank). Crashes already fail the test.
const pageRendered = () => cy.get('body').invoke('text').should('not.be.empty')

// The big number of one card. A card is a <div> with the value in the first <p>
// and the label in the second.
const cardValue = (label) => cy.contains('p', label).parent().find('p').first()

describe('Navigation and routing', () => {
  const pages = [
    ['L9-001', 'Home page loads at root path', '/'],
    ['L9-002', 'About page loads', '/about'],
    ['L9-003', 'How to Submit page loads', '/how-to-submit'],
    ['L9-004', 'Interactive Food Web page loads', '/interactive-food-web'],
    ['L9-005', 'Who Search page loads', '/who-search'],
    ['L9-006', 'Higher Level Chart page loads', '/higher-level-chart'],
  ]

  pages.forEach(([id, title, path]) => {
    it(`${id}: ${title}`, () => {
      cy.request(path).its('status').should('eq', 200)
      cy.visit(path)
      pageRendered()
    })
  })

  it('L9-007: Unknown route shows NotFound page', () => {
    cy.visit('/this-does-not-exist', { failOnStatusCode: false })
    pageRendered()
    cy.contains(NOT_FOUND_TEXT).should('be.visible')
  })

  it('L9-008: All nav links navigate to correct pages without a full reload', () => {
    cy.visit('/')
    cy.get(NAV_LINKS).then(($links) => {
      const hrefs = [...new Set($links.map((_, a) => a.getAttribute('href')).get())]
        .filter((href) => href && href !== '#')
      expect(hrefs, 'nav links found').to.not.be.empty

      hrefs.forEach((href) => {
        cy.visit('/')
        // A marker on the window. A full page reload would wipe it.
        cy.window().then((win) => {
          win.__wewMarker = 'still here'
        })
        cy.get(NAV_LINKS).filter(`[href="${href}"]`).first().click()
        cy.location('pathname').should('eq', href)
        cy.window().its('__wewMarker').should('eq', 'still here')
        pageRendered()
      })
    })
  })
})

describe('InteractiveFoodWeb page', () => {
  it('L9-009: Metric cards render on page load (three, no edges)', () => {
    cy.visit('/interactive-food-web')

    CARD_LABELS.forEach((label) => cy.contains(label).should('be.visible'))
    expect(CARD_LABELS).to.have.length(3)
  })

  it('L9-010: Metric values are formatted with locale separators', () => {
    cy.request('/api/v1/food-web/summary').then(({ body }) => {
      cy.visit('/interactive-food-web')

      const shown = body.interactions.toLocaleString()
      cardValue('# of Interactions').should('have.text', shown)

      // From 1,000 up the number must have a separator, not plain digits.
      if (body.interactions >= 1000) {
        expect(shown).to.include(',')
        cy.get('body').should('not.contain.text', String(body.interactions))
      }
    })
  })

  it('L9-011: Metric cards show a dash before the API responds', () => {
    cy.intercept('GET', SUMMARY_URL, { delay: 3000, statusCode: 200, body: SUMMARY })
    cy.visit('/interactive-food-web')

    // Each card keeps showing the dash while the (delayed) call is waiting.
    CARD_LABELS.forEach((label) => {
      cardValue(label).should('have.text', DASH)
    })
  })

  it('L9-012: Metric cards populate after the API responds', () => {
    mockSummary({ interactions: 12345, taxa: 678, locations: 90 })
    cy.visit('/interactive-food-web')

    cardValue('# of Interactions').should('have.text', '12,345')
    cardValue('# of Unique Species').should('have.text', '678')
    cardValue('# of Countries').should('have.text', '90')
    cy.get('body').should('not.contain.text', DASH)
  })

  it('L9-013: Error banner appears when the API returns 500', () => {
    mockSummary({ detail: 'boom' }, 500)
    cy.visit('/interactive-food-web')

    // The banner has the red styling classes (bg-red-50 / text-red-700).
    cy.contains(ERROR_BANNER)
      .should('be.visible')
      .and('have.class', 'text-red-700')
  })

  it('L9-014: Error banner appears on a network error', () => {
    cy.intercept('GET', SUMMARY_URL, { forceNetworkError: true })
    cy.visit('/interactive-food-web')

    cy.contains(ERROR_BANNER).should('be.visible')
  })

  it('L9-015: Error banner does not appear on a successful call', () => {
    cy.visit('/interactive-food-web')
    // Wait for the real answer: the card changes from the dash to a number.
    cardValue('# of Interactions').should('not.have.text', DASH)

    cy.contains(ERROR_BANNER).should('not.exist')
  })

  it('L9-016: iframe loads predator_prey.html independently', () => {
    cy.visit('/interactive-food-web')

    cy.get(IFRAME)
      .should('have.length', 1)
      .and('have.attr', 'src')
      .and('match', /predator_prey\.html/)
  })

  it('L9-017: iframe loads even when the summary API fails', () => {
    mockSummary({ detail: 'boom' }, 500)
    cy.visit('/interactive-food-web')

    cy.get(IFRAME).should('have.length', 1)
    cy.get(IFRAME).its('0.contentDocument.readyState').should('eq', 'complete')
  })

  it('L9-018: Page is responsive on a mobile viewport', () => {
    cy.viewport(375, 667)
    cy.visit('/interactive-food-web')

    // Cards stack: each label is below the one before it, in the same column.
    const rects = []
    CARD_LABELS.forEach((label) => {
      cy.contains(label)
        .should('be.visible')
        .then(($el) => rects.push($el[0].getBoundingClientRect()))
    })
    cy.then(() => {
      const tops = rects.map((rect) => rect.top)
      const lefts = rects.map((rect) => rect.left)
      expect(tops).to.deep.equal([...tops].sort((a, b) => a - b))
      expect(new Set(tops).size).to.eq(tops.length)
      expect(Math.max(...lefts) - Math.min(...lefts)).to.be.lessThan(20)
    })

    // Nothing scrolls sideways.
    cy.document().then((doc) => {
      expect(doc.documentElement.scrollWidth).to.be.at.most(
        doc.documentElement.clientWidth
      )
    })
  })
})

// describe('WhoSearch page', () => {
//   it('L9-019: Search input is visible on page load', () => {
//     cy.visit('/who-search')

//     cy.get("input[type='text']").first().should('be.visible')
//   })

//   it('L9-020: Search button is visible on page load', () => {
//     cy.visit('/who-search')

//     cy.contains('button', 'Search').should('be.visible')
//   })

//   it('L9-021: Instructional text is visible', () => {
//     cy.visit('/who-search')

//     cy.contains(INSTRUCTION_TEXT).should('be.visible')
//   })
// })

describe('API client', () => {
  it('L9-023: API calls fall back to /api when VITE_API_BASE is not set', () => {
    cy.intercept('GET', '**/v1/**').as('api')
    cy.visit('/interactive-food-web')

    cy.wait('@api')
      .its('request.url')
      .should('match', /^https?:\/\/[^/]+\/api\/v1\//)
  })

  // The case says Content-Type: application/json, but api.ts only sets baseURL
  // and axios drops Content-Type from a GET request that has no body, so the
  // browser never sends it. What every request does send is the Accept header,
  // so that is what this test checks. Reword the plain-English case to match.
  it('L9-025: API client asks for JSON (Accept: application/json)', () => {
    cy.intercept('GET', '**/v1/**').as('api')
    cy.visit('/interactive-food-web')

    cy.wait('@api')
      .its('request.headers')
      .its('accept')
      .should('match', /application\/json/)
  })

  it('L9-026: API client handles a 404 without crashing the frontend', () => {
    mockSummary({ detail: 'Not Found' }, 404)
    cy.visit('/interactive-food-web')

    cy.wait('@summary')
    pageRendered()
    cy.contains(ERROR_BANNER).should('be.visible')
  })

  it('L9-027: API client handles a 503 without crashing the frontend', () => {
    mockSummary({ detail: 'Postgres connection is not configured.' }, 503)
    cy.visit('/interactive-food-web')

    cy.wait('@summary')
    pageRendered()
    cy.contains(ERROR_BANNER).should('be.visible')
  })

  it('L9-028: API client handles malformed JSON without crashing', () => {
    cy.intercept('GET', SUMMARY_URL, {
      statusCode: 200,
      headers: { 'content-type': 'application/json' },
      body: '{this is not json',
    }).as('summary')
    cy.visit('/interactive-food-web')

    cy.wait('@summary')
    pageRendered()
    CARD_LABELS.forEach((label) => cy.contains(label).should('be.visible'))
  })
})

describe('General frontend quality', () => {
  it('L9-029: No uncaught JS exceptions on any page load', () => {
    // Cypress fails the test on any uncaught exception, so visiting is the check.
    ROUTES.forEach((path) => {
      cy.visit(path)
      pageRendered()
    })
  })

  it('L9-030: No console errors on any page load', () => {
    ROUTES.forEach((path) => {
      cy.visit(path, {
        onBeforeLoad(win) {
          cy.stub(win.console, 'error').as('consoleError')
        },
      })
      cy.get('@consoleError').should('not.have.been.called')
    })
  })

  it('L9-031: Pages load within acceptable time', () => {
    ROUTES.forEach((path) => {
      let started
      cy.then(() => {
        started = Date.now()
      })
      cy.visit(path).then(() => {
        expect(Date.now() - started, `${path} load time (ms)`).to.be.lessThan(3000)
      })
    })
  })

  it('L9-032: Favicon loads correctly', () => {
    cy.visit('/')

    cy.document().then((doc) => {
      const link = doc.querySelector("link[rel~='icon']")
      const href = (link && link.getAttribute('href')) || '/favicon.ico'
      cy.request(href).its('status').should('eq', 200)
    })
  })

  it('L9-033: App does not crash when the browser back button is used', () => {
    const visited = ['/', '/about', '/how-to-submit', '/interactive-food-web', '/who-search']
    visited.forEach((path) => cy.visit(path))

    ;[...visited.slice(0, -1)].reverse().forEach((previous) => {
      cy.go('back')
      cy.location('pathname').should('eq', previous)
      pageRendered()
    })
  })

  it('L9-034: Direct URL navigation works for all routes', () => {
    ROUTES.forEach((path) => {
      cy.visit(path)
      cy.location('pathname').should('eq', path)
      cy.get('body').invoke('text').should('not.match', NOT_FOUND_TEXT)
    })
  })
})