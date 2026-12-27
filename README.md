# DAB DesignFlow v0.2 | Competition edition R4

Turn a room brief into an indicative estimate, review a professional bill of quantities (BOQ) and record a human decision on a quotation. This is a synthetic, browser-local demonstration.

## Run in two steps

1. Clone this competition repository or extract its source archive. Open a terminal in the folder containing server.js. Check `node --version` for Node.js 24 LTS. Leave NODE_ENV unset.
2. Run `node server.js` and open [DesignFlow](http://127.0.0.1:4175/designflow) in a fresh browser profile. Stop with Ctrl+C. The URL uses 127.0.0.1, not localhost. If port 4175 is occupied, set PORT to another available port and substitute it in all example URLs.

No package installation, compiler, database, environment file or network account is required. The lockfile deliberately lists no dependencies. Run `node --test` from the same folder to reproduce the included offline tests.

## First minute

Open [Demo sign-in](http://127.0.0.1:4175/designflow#/designflow/sign-in), choose **Professional**, then open the sample project. Check the starting total of INR 34,070.63. Change a dimension, check the new total, then undo. Follow WALKTHROUGH.md for the other roles.

## Navigation and print

Client opens Client Workspace. Professional opens an independent Professional Workspace. Staff opens the studio dashboard. The internal administrator route opens Business backup after explicit demo selection. An authorized explicit destination takes priority. Sign out before switching accounts.

Dates use DD-MM-YYYY. Timestamps follow India Standard Time. Use the labelled date fields or Pick to open the calendar.

For PDF export, use current Microsoft Edge with A4 portrait and default margins. Prefer Edge’s Save as PDF. When using Microsoft Print to PDF, also match the printer paper size and portrait orientation, then check the saved file upright. Under More settings, turn off Headers and footers to omit the browser date, time and URL. Check the reference, revision and page number on page two before saving. Other browsers may handle page margins differently. The public evaluation uses text branding.

## Boundaries

- Use fictional names, addresses and rates only. Client, Professional and Staff are the public demo choices. For internal evaluation only, [open the synthetic administrator](http://127.0.0.1:4175/designflow#/designflow/evaluator) and choose **Continue as demo administrator**. This unlisted route is a local simulation, never a security boundary or a connected login. Anyone using this profile can switch roles. No genuine sign-in, cloud sync, delivery or server authorization runs here.
- Work remains in this browser origin. Use the same tab to switch roles. Close the disposable profile after evaluation. Treat exported files as local copies.
- Browser print provides PDF output. CSV supports tabular exchange. Native XLSX, agency-wise billing, taxes and commercial rounding rules are outside this demonstration.
- The estimator, demo workflows and tests come from the development project. This edition uses a loopback launcher with an explicit Render mode and compact presentation adapters in place of the business website, logo art and portfolio. It excludes the connected backend, hosting credentials, GA4 and private records. No source licence is granted here. Bundled fonts retain their own OFL notices.

## Render Free web service

Use only this competition repository after publication and deployment approval. Keep the offline R4 ZIP as a fallback. Choose **Web Service**, native **Node**, **Free**, branch **main**, root directory blank, auto-deploy **Off**. Use the default onrender.com domain without a custom domain. No persistent disk, database, secrets or external services are needed.

| Setting | Value |
| --- | --- |
| Node version | 24.x via package.json engines. Leave NODE_VERSION unset. |
| Build command | node --test |
| Start command | node server.js |
| Health check path | /healthz |
| Environment | NODE_ENV=production |

Render provides RENDER=true, RENDER_EXTERNAL_HOSTNAME and PORT. With the assigned hostname the server binds to 0.0.0.0 on PORT (default 10000). Render terminates HTTPS. Local mode stays on loopback. The server accepts GET and HEAD requests for the manifest, demo routes and health probe. Never supply business credentials. Anyone can switch roles. Do not import real project files or put personal details in URLs. Browser storage stays separate per origin and profile. Hosts may log request metadata.

After approval, check HTTPS /healthz for 200, / for a redirect to /designflow and /designflow#/designflow/sign-in for the three demo choices. Follow [the walkthrough](WALKTHROUGH.md), using the assigned HTTPS origin throughout. Verify print preview and a saved revision in a disposable profile. Expect cold starts after inactivity and possible free-tier limits. Use the offline edition if hosting is unavailable.

## Evidence

[History and evidence cross-reference](HISTORY.md) maps original milestones to the filtered commits. Submit the original R4 Evidence Pack separately. The offline ZIP and hosted adapter have different source trees and checksums. No public deployment or online security claim is implied.
