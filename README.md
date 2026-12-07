# VeraCare

VeraCare frontend extracted from the supplied single-file HTML into separate HTML, CSS, and JavaScript files. The original UI and feature code are retained, with the RxDecoder API call moved behind a server-side endpoint so the provider key is not exposed in browser code.

## Project structure

```text
VeraCare/
├── index.html
├── css/
│   └── style.css
├── js/
│   ├── app.js
│   ├── rx-decoder.js
│   ├── rx-lightbox.js
│   └── blood-bank.js
├── api/
│   └── rx-decoder.js
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## Run locally

This project uses Firebase browser modules, CDN-hosted Font Awesome and Leaflet, and a Vercel-style serverless function for RxDecoder. Do not open `index.html` directly with `file://`; serve it through a local web server and use a host that supports the `/api/rx-decoder` function (for example, Vercel) for the AI feature.

## Configure RxDecoder securely

1. Revoke/rotate the Anthropic API key that was previously embedded in the uploaded HTML. Treat it as exposed.
2. Add the new key as the hosting provider environment variable `ANTHROPIC_API_KEY`.
3. Deploy the `api/rx-decoder.js` serverless function with the site. The key must never be placed in `index.html`, any file under `js/`, or a public `.env` file.

The RxDecoder browser code sends requests to `/api/rx-decoder`; the server function calls Anthropic using the environment variable. Other Firebase settings remain in the existing frontend module as they were in the source.

## Notes

- External CDN dependencies from the source are retained.
- The extracted files preserve the original script order and module type.
- This is a structural split, not a full backend migration or a production security audit. Review Firebase Security Rules and any remaining configuration before public deployment.
