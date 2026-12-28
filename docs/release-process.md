# Release Process

English | [简体中文](./release-process.zh-CN.md)

1. Update `version` in [package.json](../package.json) (the web app, desktop runtime, and installers all read it at build time)
2. Run `pnpm changelog` to generate CHANGELOG
3. `git add package.json CHANGELOG.md` → `git commit -m "chore: release vx.y.z"` → `git push`
4. `git tag vx.y.z` → `git push origin vx.y.z` to trigger [release.yml](../.github/workflows/release.yml): the tag is checked against the root version first, then the web app builds; a plain tag deploys it to Pages, a prerelease tag skips that deployment. Desktop packages in parallel on Windows / macOS / Linux runners; `publish` creates the GitHub Release after all of them finish (body taken from the `## vx.y.z` section in CHANGELOG)
5. Open and verify

A tag whose version carries a hyphen suffix (`v1.2.3-beta.1`, `v1.2.3-rc.1`) publishes the GitHub Release as a **pre-release** and leaves the Pages site on the latest stable build; a plain `v1.2.3` tag publishes it as the stable release and updates Pages. Root `package.json` holds the same string, suffix included.

| Purpose | URL |
| --- | --- |
| Repository | https://github.com/zhang-brook/schema-editor |
| Pages | https://zhang-brook.github.io/schema-editor/ |
| Changelog | https://github.com/zhang-brook/schema-editor/blob/main/CHANGELOG.md |
| Releases | https://github.com/zhang-brook/schema-editor/releases |

Release assets: `schema-editor-vx.y.z.zip` / `.tar.gz` (web); desktop artifacts are named by OS and architecture:

- `schema-editor-vx.y.z-windows-x64-setup.exe` (installer) / `-windows-x64-portable.exe` (portable)
- `schema-editor-vx.y.z-macos-universal.dmg` (manual install) / `.zip` (in-app update)
- `schema-editor-vx.y.z-linux-x86_64.AppImage` / `-linux-amd64.deb`
- Update metadata per platform: `latest.yml`, `latest-mac.yml`, `latest-linux.yml`; the Windows installer and macOS zip also include `.blockmap` files for delta downloads

The version in file names comes from the root `package.json` and must match the tag.

## Self-hosted update metadata (COS + CDN)

The desktop app reads its channel files (`latest.yml`, `latest-linux.yml`, `alpha.yml`, `alpha-linux.yml`) from GitHub by default. GitHub is probed with a 4-second timeout first, and when it does not answer the app reads them from `https://schema-editor-dl.brookzhang.com/updater/` instead (configured under `update.metadataBaseUrl` in [project.config.json](../project.config.json)).

Every release runs the `metadata` job in [release.yml](../.github/workflows/release.yml) (`needs: publish`). It runs `node scripts/update-metadata.mjs --tag <tag>`, fetches the channel files from the GitHub Release, checks their version against the tag, rewrites installer URLs to absolute GitHub URLs, then uploads them with a pinned coscli to the `updater/` prefix of the `schema-editor-1302260381` bucket (region `ap-shanghai`). A stable tag refreshes `latest*.yml` and repoints `alpha*.yml` at the newest prerelease; a prerelease tag refreshes `alpha*.yml` only. If the job fails, re-run it on its own without rebuilding the release.

Two repository secrets are required: `TENCENTCLOUD_SECRET_ID` and `TENCENTCLOUD_SECRET_KEY` (the `QcloudCOSDataWriteOnly` preset is enough; the job disables coscli's bucket-type detection). The bucket must allow anonymous read (public read / private write, or CDN origin authorization), otherwise clients get 403 from the CDN. Keep the CDN's default query-in-cache-key behaviour (the client bypasses cached files with a timestamp query); if query filtering is enabled, give `/updater/*` a very short TTL.

The app requests `<base>/latest.yml` (Windows) and `<base>/latest-linux.yml` (Linux AppImage); with alpha updates enabled it requests `<base>/alpha.yml` or `<base>/alpha-linux.yml` instead. Channel files carry the version, notes and installer sha512; installer bytes try direct GitHub first, then the mirror tiers.

## CNB update mirror (first tier)

Installer bytes are tried in a fixed order: direct GitHub download first, then the mirror tiers under `update.mirrors` in [project.config.json](../project.config.json). Tier 1 is the public CNB Release repository `abrooka/schema-editor-release` under the fixed tag `update`; the GitHub proxy tiers after it are the fallback path. Channel files stay on GitHub and the self-hosted source, so sha512 verification never depends on the mirror.

Release order puts bytes before metadata: once `desktop` finishes, `desktop-mirror-cnb` uploads and anonymously re-verifies the Windows installer and Linux AppImage, `publish` needs `desktop-mirror-cnb`, and `metadata` refreshes the COS channel files last. A failed mirror job blocks the release.

One-time setup on cnb.cool: a public repository `abrooka/schema-editor-release` (with a `main` branch) plus an access token scoped to it with **repo-release: read & write** and **repo-code: read & write**, stored as the `CNB_TOKEN` repository secret. To backfill an older version locally:

```bash
export CNB_TOKEN='<token>'
pnpm publish:cnb -- --dir app/desktop/release
```

## Notes

- The CHANGELOG section title must match the tag; otherwise the Release body falls back to a placeholder
- Running `pnpm changelog` again for the same version is blocked (exit 1); delete that section or restore CHANGELOG.md first
- Only pushing a `v*` tag triggers the workflow; regular commits do not
- A prerelease tag still publishes the web zip/tar.gz and desktop installers, but skips the Pages deployment and omits the Live Preview link from its release body
- Pages deployment does not wait for desktop packaging; the Release is published only after all three platforms finish
- Packaging always uses `--publish never`: installers and `latest*.yml` are attached by the `publish` job. electron-builder would otherwise upload by itself when building on a tag, and without `GH_TOKEN` in CI the whole packaging job would fail
- No code signing is configured: Windows shows a SmartScreen prompt on first install, and the macOS build is blocked by Gatekeeper with no in-app update entry for now; signing and notarization will enable it later
- Do not delete `latest.yml` / `latest-mac.yml` / `latest-linux.yml` from a published Release or change the installers in its gallery, or installed apps will fail to find updates or fail verification
- In-app updates check `releases/latest` by default; ticking "Check alpha updates" in the update dialog also includes prerelease Releases (electron-updater's prerelease channel expects that Release to ship the platform metadata files)
- Mirror tiers and the self-hosted metadata URL live under `update` in the root `project.config.json` (an empty `metadataBaseUrl` keeps checks on GitHub with mirror fallback only); in development, set `SCHEMA_EDITOR_MOCK_UPDATE=available|none|error` to run the whole update dialog locally
