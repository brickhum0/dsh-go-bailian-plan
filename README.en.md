# dsh-go-bailian-plan

A native **dsh-go** phone-app plugin that shows the Alibaba Cloud Bailian personal Token Plan usage as a one-line strip above the composer.

GitHub: <https://github.com/brickhum0/dsh-go-bailian-plan> · Contributions, branches and PRs are welcome (MIT).

[简体中文](README.md) · [English](README.en.md)

## Preview

![Bailian Token Plan expanded sheet and collapsed strip](https://raw.githubusercontent.com/brickhum0/dsh-go-bailian-plan/main/docs/screenshots/usage.jpg)

Collapsed, one line above the composer:

```text
百炼 ⠀5.0% ⠀1.00k/20k
```

> `⠀` is an invisible U+2800 blank. The app collapses consecutive whitespace in a strip, so the second visual space is represented by U+2800. The collapsed state intentionally omits the words “used” and “Credits”; it uses compact units: the used value keeps 2 decimals, and the total is abbreviated with k/M/B and trailing zeros removed. The sheet shows the full values. The app caps strips at 24 runes, truncating overflow to 23 runes plus `…`.

Tap the strip to open a bottom sheet with two metrics:

```text
Used Credits    1,000.88
Total Credits   20,000
```

The interaction mirrors the built-in ActivityStrip → TrajectorySheet: a capsule, tap to open a sheet, drag down or tap outside to close.

## Features

- Queries the personal Token Plan usage with an Alibaba Cloud RAM AccessKey: ACS3-HMAC-SHA256 signing → short-lived CLI token → personal usage endpoint.
- Collapsed strip order: `百炼 percentage used/total`; expanded sheet shows only used and total Credits.
- Shared 5-minute timer; immediate refresh on `turn.completed` with cache epoch invalidation.
- Coalesces concurrent requests inside one epoch; the sheet can reuse a 60-second strip cache within the same epoch.
- Handles timeouts, hung response bodies, response size limits, redirects, late responses from an older epoch, and permission/auth failures.
- No third-party npm runtime dependencies; Node.js built-ins only.

## Install

From the public npm package (the plugin market uses the same package name; available once published):

```sh
dsh plugin --profile web add dsh-go-bailian-plan
```

From the plugin directory (the phone engine uses the `web` profile):

```sh
cd "$DSH_HOME/dsh-go/plugins/dsh-go-bailian-plan"
dsh plugin --profile web add "$PWD"
```

Other users can install directly from GitHub:

```sh
dsh plugin --profile web add github:brickhum0/dsh-go-bailian-plan
```

You can also clone the repository and use the local-path install above. The npm package name and the GitHub repository are both `dsh-go-bailian-plan`.

Restart the engine from the app’s “引擎” page after changing `lib/`; manifest and documentation changes are hot-reloaded. Uninstall with:

```sh
dsh plugin --profile web remove dsh-go-bailian-plan
```

## Credentials and permissions

**No real AccessKey is stored in this repository, the tests, or CI.** At runtime the plugin reads these references from the DSH credential store, falling back to same-named environment variables only when the service is absent:

```text
ALIBABA_CLOUD_ACCESS_KEY_ID
ALIBABA_CLOUD_ACCESS_KEY_SECRET
# Only for temporary STS credentials
ALIBABA_CLOUD_SECURITY_TOKEN
```

Keep the real values in `$DSH_HOME/.credentials.yaml` under `refs:`; that file is outside the plugin directory. Tests and examples only use placeholder values such as `TEST-AK`, `TEST-SK`, and `<your-...>`. See [docs/CREDENTIALS.md](docs/CREDENTIALS.md).

Use a dedicated RAM user and grant `AliyunTokenPlanReadOnlyAccess`, `AliyunBSSReadOnlyAccess`, the Model Studio “Subscribe Plan” read permission, and a custom policy allowing `modelstudio:GenerateCLIAccessToken`. The last one is easy to miss: every refresh exchanges the AccessKey for a temporary CLI token, and omitting it returns 403. See the [Token Plan permissions guide](https://help.aliyun.com/zh/model-studio/token-plan-permissions-and-usage) and the included [Alibaba Cloud AccessKey guide](docs/reference/阿里云AccessKey配置指南.md) (the original document uses the dsh-cost-meter UI as an example; its RAM permissions and troubleshooting apply here). The AccessKey is an Alibaba Cloud RAM AccessKey, not a model `sk-sp-...` API key.

## Refresh and caching

- One shared 5-minute timer for all subscribed strips and sheets.
- `turn.completed` is handled only for `backend=dsh`; it increments the epoch, makes old cache entries ineligible as fresh values, and notifies active feeds.
- Concurrent loads in the same epoch share one in-flight request; results from an older epoch are discarded.
- The strip’s first load is forced; the sheet’s first load may reuse a same-epoch cache entry up to 60 seconds old.
- On a timer refresh failure with a previous value, the strip keeps the old value with a warning tone. Unload aborts in-flight requests and clears the timer.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full state machine and error codes.

## Repository layout

```text
dsh-go-bailian-plan/
├── .github/workflows/test.yml   # CI: npm test
├── .gitattributes
├── .gitignore
├── CHANGELOG.md
├── CONTRIBUTING.md
├── LICENSE                      # MIT
├── README.md
├── README.en.md
├── SECURITY.md
├── THIRD_PARTY_NOTICES.md
├── cordis.patch.yml
├── package.json
├── lib/
│   ├── bailian.js               # signing, fetch, parsing, bounded reads
│   ├── index.js                 # plugin registration, cache/timer/turn control
│   └── view.js                  # strip/sheet text and display rules
├── scripts/
│   └── smoke.mjs                # normal/boundary/error/concurrency tests
└── docs/
    ├── ARCHITECTURE.md
    ├── CREDENTIALS.md
    ├── TESTING.md
    ├── reference/
    │   └── 阿里云AccessKey配置指南.md
    └── screenshots/
        └── usage.jpg
```

## Development and tests

```sh
cd "$DSH_HOME/dsh-go/plugins/dsh-go-bailian-plan"
npm test
node "$DSH_HOME/skills/dsh-go-plugin/kit/bin/check.mjs" . --load --lang zh
```

`npm test` is fully offline and uses mock fetch: signing requests, timeouts (including a hung response body), redirects, response size limits, the 5-minute timer, concurrent first loads, cache reuse, turn-end refresh, error messages, and idempotent stop. If the dsh-go plugin test host is available locally, an integration section runs as well; otherwise only the offline part runs. See [docs/TESTING.md](docs/TESTING.md).

GitHub Actions runs `npm test` on Node 24.

## Security

- Only two fixed HTTPS endpoints are contacted: `modelstudio.cn-beijing.aliyuncs.com` and `bailian-cs.console.aliyun.com`.
- Redirects are refused; response bodies are read with a byte cap and a timeout that covers header and body.
- AccessKeys, temporary tokens, and raw upstream error bodies are never written to logs, cache, or view data.
- Node.js built-ins only; no third-party npm runtime dependencies.
- Before uploading or publishing, exclude `$DSH_HOME/.credentials.yaml`, `.env` files, session logs, diagnostics bundles, and chat exports—they may contain a key that was pasted earlier.

See [SECURITY.md](SECURITY.md).

## Known limitations

- Personal usage goes through an internal Model Studio console gateway, not a stable public OpenAPI; endpoint/API constants may need updating if the upstream changes.
- Only the China-site personal (Solo) Token Plan is supported; team plans use a separate seat API.
- Quota is account-wide and includes usage from other clients/machines.
- The app caps strips at 24 runes, truncating overflow to 23 runes plus `…`; the compact format (used `1.00k`, total `20k`) normally fits, but very large values can still be truncated. The sheet always shows full values.
- While a turn is generating, the app uses the input-dock line for its built-in activity strip; the plugin strip returns after the turn.
- If other plugins also contribute a `composer.strip`, the app rotates between them; disable the other strip in that plugin’s native surface settings if you want only this one.
- On an older app without `onEvent` or `presentation: "sheet"`, the plugin degrades gracefully to no turn listener / a pushed panel page instead of failing to load.

## License and acknowledgements

This project is licensed under the [MIT License](LICENSE).

The Alibaba Cloud AccessKey flow (temporary CLI token and personal usage endpoint) was informed by [dsh-cost-meter](https://github.com/Han-1413141/dsh-cost-meter) (MIT); attribution and its MIT text are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The host project is [ccch1mneyyy/dsh-go](https://github.com/ccch1mneyyy/dsh-go).

This is a community plugin and is not affiliated with or endorsed by Alibaba Cloud / Bailian or the dsh-go project.

## Contributing

The GitHub repository is public: <https://github.com/brickhum0/dsh-go-bailian-plan>. Branch from `main`, open issues, and submit PRs. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md) first.

## Before publishing

The npm package name is `dsh-go-bailian-plan` (`private` removed, `publishConfig.access=public`), and the GitHub repository, `repository`, and `homepage` fields are set. To publish a new version:

1. Update `CHANGELOG.md` and the version;
2. Run `npm test` and the official checker;
3. Check for credentials and chat/log exports using [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md);
4. `npm publish --registry=https://registry.npmjs.org`.
