# Ad research setup

Find the video ads that other businesses keep running in Meta's Ad Library for any trade and area, break the best ones down shot by shot, and remake one for your brand.

> **Built on [rea-video](https://github.com/JuneYaooo/rea-video) by JuneYaooo** (Apache License 2.0, 18k+ stars on GitHub), the open-source tool that reverse-engineers a video shot by shot. This repo uses it unmodified and builds the ad research and remake workflow on top. See [Credit](#credit-and-licence).

**[Watch the walkthrough (2:52)](https://youtu.be/pBXOF3JSdCw)**

**Read the full guide first: [guide/Ad-Research-Setup-Guide.pdf](guide/Ad-Research-Setup-Guide.pdf).** It covers how it works, accounts and keys, costs, setup, your first campaign, where to change things and the known limits.

## What it does

1. Searches Meta's public Ad Library (through Apify) for active video ads in your trade, at home and abroad.
2. Drops non-fits (duplicates, templates, article and job pages, then a Claude relevance check).
3. Ranks ads by days running, number of versions and how many ads the advertiser runs.
4. Watches the strongest ones (frames + transcript) and scores them against the ad you want to make.
5. Sorts them into **Remake**, **Steal the hook** and **Steal the look**.
6. Breaks one down shot by shot with rea-video, rewrites it for your brand kit and, with "Make the video", generates the AI shots on Higgsfield and assembles a finished video plus post copy.

## What's in here

| Path | What it is |
|---|---|
| `pipeline/remaker/` | The Python pipeline (scout, judge, rank, remake, sync) |
| `pipeline/modal_app.py` | Cloud worker on Modal (trigger, jobs, media store) |
| `pipeline/brands/demo-cleaning/` | A made-up example brand kit |
| `pipeline/campaigns/example-office-cleaning.json` | An example campaign |
| `dashboard/` | Next.js dashboard: Campaigns, Ad Wizard, Library, Brand kits |
| `guide/` | The PDF guide and its HTML source |

## Quick start

You need Python 3.12, Node.js 22, ffmpeg/ffprobe and git, plus accounts with Apify, Higgsfield, Anthropic (or a Claude subscription on a laptop), Modal, Neon and Vercel. No Meta account is needed.

```bash
# pipeline
cd pipeline
git clone https://github.com/JuneYaooo/rea-video.git vendor/rea-video
git -C vendor/rea-video checkout ebe853e330d63719a1f91754f789647c515eac19
python -m venv .venv && source .venv/Scripts/activate   # macOS/Linux: .venv/bin/activate
pip install -e "vendor/rea-video[ocr,asr]"
pip uninstall -y opencv-python && pip install --force-reinstall --no-deps "opencv-python-headless>=4.8,<5"
pip install -r requirements.txt
cp .env.example .env        # fill in your keys; leave unused lines empty

# dashboard
cd ../dashboard
npm ci
cp .env.example .env.local  # fill in your values
npm run db:push
npm run dev                 # http://localhost:3000

# cloud worker
cd ../pipeline
modal token new
modal secret create rea-secrets ANTHROPIC_API_KEY=... HIGGSFIELD_API_KEY=... HIGGSFIELD_SPEND_CAP=5 \
  APIFY_KEY=... DATABASE_URL=... BLOB_READ_WRITE_TOKEN=... MODAL_TRIGGER_TOKEN=...
modal deploy modal_app.py   # in Git Bash: MSYS_NO_PATHCONV=1 modal deploy modal_app.py
```

The guide explains each step: which URL from `modal deploy` goes where, the optional private media store, and why brand kits must exist in the dashboard for the cloud worker.

## Costs (December 2026)

| | Cost |
|---|---|
| One scout, Apify | about $0.45-0.49 (measured $0.44 for 585 ads), plus up to $0.15 for backfill |
| One scout, Claude in the cloud | about $0.70-0.90 (estimate); $0 extra on a laptop Claude subscription |
| A 30 s remake with 3 AI shots and title cards, Higgsfield | $1.19 (measured) |

Set `HIGGSFIELD_SPEND_CAP` before your first run: with it unset or 0, nothing is spent.

## Known limits

- **Meta shows no performance data for ordinary ads.** "Days running" is a clue that an ad works, not proof.
- **"Make the video" fails at the price check right now.** Higgsfield changed the wording of the Kling price, `estimate()` in `pipeline/remaker/higgsfield.py` no longer reads it, and the worker refuses to guess, so nothing is spent on Higgsfield. The breakdown and the rewrite still work. Full details are in section 8 of the guide.
- **Parts of it assume a laptop:** the default Claude "subscription" brain needs the `claude` CLI logged in, and the laptop runner works only while a terminal keeps it open.
- **The dashboard has one shared password** and no user accounts.

## Credit and licence

- **rea-video** by JuneYaooo, <https://github.com/JuneYaooo/rea-video>, Apache License 2.0. Used **unmodified**, pinned to commit `ebe853e`, and installed during setup (not copied into this repo). The pipeline calls its `decompose`, `review` and `apply-review` commands and its speech transcription.
- **What we added:** the Meta Ad Library scout (search, filter, judge, rank, sort), the Claude review, rewrite and shot plan for a brand kit, Higgsfield generation with a spend cap, video assembly with title cards and captions, the Modal cloud worker and the dashboard.
- **Licence:** Apache License 2.0 (`LICENSE`). Notices are in `NOTICE`. The Poppins fonts are under the SIL Open Font License (`pipeline/remaker/fonts/OFL.txt`).
