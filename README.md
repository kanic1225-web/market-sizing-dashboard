# Market size dashboard

An interactive page that estimates how many buyers a new electric sports car could find in Japan.
It shows three methods side by side and lets you change the filters.

**Live page:** https://market-sizing.kanic1225.workers.dev

## What is on the page

| Section | What it shows |
|---|---|
| Overview | Three nested circles, in households: those that could buy (TAM), those we target (SAM) and those expected to buy (SOM) |
| Top-down | A funnel from all households in Japan down to those that could buy and keep the car: age, income, parking, charging, already has a car |
| Bottom-up | Not done yet |
| Comparison | What happened to sales when other petrol cars were replaced by electric ones |
| Sources | Where every number comes from, its terms of use, and links to the place it is used |

Top-down and Comparison each end with a "Limits" page that lists the weak points of the method.

## How it is built

Plain HTML, CSS and JavaScript. No framework and no build step. The charts are SVG drawn by hand.
It runs on Cloudflare Workers.

The live page reads its tables from a Google Sheet, so a number changed there shows on the page a few minutes later.
If the sheet cannot be reached, the page uses the saved copy in `topdown/site/dist/data/snapshot.json`.
A copy you run yourself uses that saved copy too.

| Folder | What is in it |
|---|---|
| `topdown/site/dist/` | The page itself: `index.html`, `css/`, `js/`, the data copy and the map data |
| `topdown/site/dist/js/engine.js` | All the calculations, with no page code in it |
| `topdown/site/src/` | The small server that hands out the data |
| `topdown/app_data/` | One table per topic, as tab-separated text (the same data as `dist/data/snapshot.json`) |
| `tools/topdown_dashboard/` | The script that builds the data, the tests, and a longer technical readme |

## Run it on your computer

You need [Node.js](https://nodejs.org).

```
cd topdown/site
npx -y wrangler@4 dev
```

Then open the address it prints.

## Tests

```
node --test tools/topdown_dashboard/tests/*.test.mjs
```

The Python tests and `build_data.py` rebuild the data tables from raw source files.
Those raw files and one small private settings file are not in this repository, so they only run on the author's computer.
The page does not need them: it reads the finished tables in `topdown/app_data/` and `snapshot.json`.

## Data and credits

Every source, its credit line and its terms of use are listed on the Sources page of the dashboard
and in `topdown/app_data/sources.tsv`. If you reuse the data, keep those credit lines and check the terms of each source.

The car's weight and size on the page are example values. Anything you type there stays in your browser.
