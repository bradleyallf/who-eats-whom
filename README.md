# Who Eats Whom

Who Eats Whom is a citizen science project and a searchable database of feeding interactions documented on iNaturalist. Use the website to find out what a species eats, what eats it, and where people have photographed those interactions.

**[Explore Who Eats Whom](https://www.whoeatswhom.org/)** · [Contribute an observation](https://www.inaturalist.org/projects/who-eats-whom) · [Read the paper](https://doi.org/10.1371/journal.pbio.3003988)

## Explore the food web

Search for a species such as Great Blue Heron and choose whether to look up what it eats or what eats it. Browse the photos, view the results on a map or in a species-level network, or download the search results as a CSV. Open **Interactive Food Web** to explore the global network.

Each feeding record links two iNaturalist observations, one for the eater and one for the organism being eaten. The same photo can document both. The records reflect what observers encounter, photograph, and share, so gaps in the data should be interpreted as gaps in documentation.

## Contribute

- **Feeding observations.** Join the [iNaturalist project](https://www.inaturalist.org/projects/who-eats-whom) and follow its instructions for adding and linking the two observations.
- **Website feedback and code.** Report bugs or suggest improvements through [GitHub Issues](https://github.com/bradleyallf/who-eats-whom/issues). For code contributions, open a pull request against `production`.

## Run the website locally

This repository contains the React web app, built with Vite and managed with Nx. Use Node.js 20.19 or newer within the Node 20 series, which is the major version pinned in [`.nvmrc`](.nvmrc).

```sh
git clone https://github.com/bradleyallf/who-eats-whom.git
cd who-eats-whom
npm ci
npm exec nx -- serve who-eats-whom
```

Open [http://localhost:4200/](http://localhost:4200/). The app uses the iNaturalist API to fetch observations.

| Task | Command |
| --- | --- |
| Run unit tests | `npm exec nx -- test who-eats-whom` |
| Build the site | `npm exec nx -- build who-eats-whom` |

The build output goes to `dist/who-eats-whom`. Application code is in [`src/`](src/) and static assets are in [`public/`](public/).

## Cite Who Eats Whom

Allf BC, Mallavarapu A, Kikuchi DW, Vasudeva N, Dunn RR (2026). Who Eats Whom? A global food web derived from citizen science. *PLOS Biology* 24(9), e3003988. [https://doi.org/10.1371/journal.pbio.3003988](https://doi.org/10.1371/journal.pbio.3003988)

Thanks to the iNaturalist community for documenting feeding interactions and identifying the organisms in them.
