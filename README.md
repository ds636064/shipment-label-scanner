# ParcelScan

A mobile-friendly shipment label scanner. Photos are OCR-processed in your browser and are not uploaded by the app. Review and correct extracted fields before sending or downloading.

## Run locally

```sh
npm ci
npm run dev
```

## Permanent hosting

The GitHub Actions workflow builds and publishes the app to GitHub Pages whenever changes are pushed to `main`. Enable **Settings → Pages → Build and deployment → GitHub Actions** once in the repository settings.

## Google Sheets connection

The web app cannot call Claude's Google Sheets MCP directly. Instead, it supports the equivalent `get_values`, `append_values`, and `batch_clear_values` operations through a small Google Apps Script web app:

1. Create a Google Apps Script project and paste in `apps-script/Code.gs`.
2. In **Project Settings → Script properties**, add `APP_TOKEN` with a long random value you choose.
3. Deploy as a web app, executing as your Google account. Restrict access to people you trust; the app token is an additional check, not a substitute for Google access controls.
4. Share the target spreadsheet with the Google account that owns the script.
5. In ParcelScan, enter the deployed web app URL, the same token, and the spreadsheet URL.

The script only supports the three spreadsheet operations used by this app. It does not expose a general-purpose Sheets proxy.

## Notes

- OCR uses a locally hosted Tesseract.js worker and English model in the browser. Label photos stay on the device; OCR results can be imperfect, so check the highlighted fields.
- Camera access requires HTTPS or localhost and browser permission.
- CSV download is generated locally by the browser.
- Google Sheets requires the one-time Apps Script setup above; this website does not have Claude's `window.claude` artifact APIs.
