# Talus for DeepSeek Harness

English | [简体中文](README.zh-CN.md)

`dsh-plugin-talus` 0.3.1 bundles the [Talus skill](skills/talus/SKILL.md) for
DeepSeek Harness (dsh), with a host request tool and credential broker. It supports
server management, SSH execution, monitoring, SFTP, and service relay. The complete
skill, helpers, and references are included; installation does not require the
rest of the Talus source repository.

## Requirements

- Node.js `^24.22.3 || >=26.13.1` and DSH 0.4.0-rc.2. The package's `engines.dsh` range is
  `~0.4.0-rc.2`; dsh's plugin API is still in preview.
- A running Talus instance reachable from the dsh host over HTTPS, with a trusted
  TLS certificate. HTTP URLs and certificate-validation bypasses are not supported.
- A Talus API key with scopes for the intended tasks. See the bundled
  [permission guide](skills/talus/SKILL.md#authentication-and-permissions).

## Install

From the Talus repository root, install into the Web profile:

```bash
npm ci --ignore-scripts --prefix ./plugins/dsh
dsh plugin --profile web add ./plugins/dsh
```

For an independent copy of this plugin directory, use its absolute path instead
of `./plugins/dsh`. A directory installation links the directory and does not
install its dependencies: run `npm ci --ignore-scripts` in a source checkout
first, or `npm install --omit=dev --ignore-scripts` in an extracted package
directory without a lockfile. The third-party plugin interface also accepts a
local absolute directory. Restart the selected profile after installation.

Some DSH SDK packages declare additional host services as peers, so pnpm may
still report indirect peer warnings. Verify the Talus component is running in
the selected profile; warnings alone do not confirm that it loaded. Keep the
bundled entry id `talus` unchanged if editing the profile patch: the settings
panel uses that id.

DSH 0.4 disables the credentials service in its stock `headless` profile.
Talus needs an active credentials provider and a configured URL to run there.
Use the Web profile for interactive configuration. For Desktop, launch Desktop once
to initialize its profile, fully quit it, then install with `--profile desktop`
and relaunch. Installing into `web` does not install into the other profiles.

## Configure in the plugin page

Open dsh over HTTPS or at `localhost` / a loopback address. An HTTP page on a
non-loopback host is not a secure browser context and cannot save credentials;
use HTTPS for remote access. Then open **Plugins → Talus**. Enter the HTTPS instance base URL, such as
`https://talus.example.com`, without `/api/v1`, and the API key from
**Talus Web UI → API Keys**, then save. Changes apply to later requests without
reinstalling the plugin or restarting dsh. The plugin starts its host broker
itself; do not manually launch the standalone broker.

The password field never displays the saved key. Leave it blank to keep the
credential for the same URL, or choose **Clear saved API key** and save to remove
it. Credentials are bound to the configured URL: changing the target requires
entering a key for that target, so the old key is not sent to a different instance.
There is no API-key environment fallback. Do not paste the key into chat, put it
in the workspace, or export it to the model's shell.

The model uses `talus_request` with a required `path` and optional `method`,
`json`, `headers`, and `timeout_ms`. It returns `status`, `headers`, and a string
`body`. Text/JSON request and response bodies are limited to 1 MiB. The transport
deadline normally defaults to 30000 ms and can be set up to 300000 ms. For Exec
it allows five seconds beyond the requested SSH budget where possible.
An explicit deadline wins. Check `exec.outcome`, `exec.exit_code` and truncation
flags even on HTTP 200. The tool asks compatible Hubs to retain at most 64 KiB
per stream. Use the helper with `--output` for larger responses.
The host obtains the saved
key and adds the existing `X-API-Key` header only to the configured HTTPS
destination. TLS protects the header in transit; redirects are not followed.
The Talus backend authentication protocol stays the same.

Use a shell on the DSH host for transfers. The local broker socket and helper
are unavailable on a separate execution host. Binary uploads and downloads use the bundled Node helper's `--data-file`
and `--output` options; the host tool does not accept local file paths. The helper
connects through a local Unix-domain socket or Windows named pipe and also
handles larger JSON/text bodies. On Windows, the named pipe and descriptor rely
on inherited Windows ACLs; the plugin does not set or verify a dedicated pipe
ACL. Restrict the account and temporary directory to trusted users. Shell tools receive only
`DSH_TALUS_BROKER` and `DSH_TALUS_HELPER` paths, never an injected API key. The
skill maps these paths to `TALUS_BROKER` and `TALUS_REQUEST` for each shell call.

For long transfers use [resumable uploads](skills/talus/references/files.md#resume-an-upload)
with `--upload-state FILE`. Keep that local file private. The helper checks
the Hub's offset before resuming and reports success after SHA-256 verification
and publication. It never retries an SSH command automatically.

## Automatic name lookup

**Include server and service names in model context** is on by default in
**Plugins → Talus** (`resourceContext`). Clear it and save to opt out, even
before entering a key. DSH must allow optional runtime context and expose
`talus_request` to the agent. This applies to every eligible conversation
in that profile, including conversations about other topics.

On first use the plugin reads `GET /api/v1/servers/summary` (`servers:read`)
and `GET /api/v1/services` (`services:read`) in parallel. Each list respects
the key's server restrictions. The model receives a JSON snapshot of up to
4 KiB with permitted names, IDs, service display names and visible server
associations. Connection details, descriptions and guides are excluded.
Keep secrets out of names. Names may remain in chat history. Start a new
conversation when switching accounts.

The session reuses the snapshot for five minutes and refreshes on the next
request. Changes made elsewhere, including permission changes, can take that
long to appear. Saving a different URL or key clears the cached view. A slow
or denied list can leave a partial directory. If a name is missing or ambiguous,
ask for a fresh lookup with `talus_request`. Actions still require the usual
permissions, target verification and confirmation.

## Credential storage and migration

DSH's credentials service stores each key under a reference derived from the
instance address. A key already saved for this address in the same credential
store can be reused. For older installations with a key in the plugin settings,
enter it once in the form. Talus ignores legacy fields and the default provider's
process and dotenv fallbacks, including after clearing a saved key. Saving also
clears the legacy configuration field.
The default `credentials-local` provider uses local files (`0600` on Unix);
Windows access depends on the files' ACLs. It is not an OS-encrypted keychain or a strong boundary between
processes running as the same user. This plugin avoids handing the key to the
model, its shell environment, or command arguments. If the model can freely read
that user's credential directory, stronger isolation needs an OS keychain-backed
provider or separate OS accounts and permissions.

For an existing HTTP instance, configure HTTPS before saving its URL here. An old
HTTP setting may remain visible for editing, but all requests reject it.
`TALUS_URL` / `TALUS_API_KEY` and direct authenticated `curl` calls belong to the
older external-client workflow; this plugin and its skill no longer use them.
Configure the plugin's host credentials even when using a headless profile.
The Talus deployment `.env` does not configure this plugin.

## Verify

Confirm that the available skills include `talus`, then ask:

> Use the talus skill and talus_request to list my servers. Make a real request
> and report their names and status.

This task requires `servers:read`. For a service-only key, ask to list registered
services and read a service's usage guide instead. Installation and skill loading
do not by themselves verify a live Talus connection.

## Update or remove

Fully stop the target profile before updating. Remove the installed plugin before
adding the updated directory, then restart the profile:

```bash
dsh plugin --profile web remove dsh-plugin-talus
npm ci --ignore-scripts --prefix ./plugins/dsh
dsh plugin --profile web add ./plugins/dsh
```

These paths assume the Talus repository root; use an absolute path for a standalone
copy. Replace `web` with your profile throughout. To uninstall, run only the
`remove` command. After reinstalling, check the settings and follow the credential
migration guidance above.

## Maintain and distribute

The repository's `skills/talus/` is the maintained source. The shared script syncs
the skill, license and icon, then adds dsh configuration instructions to the bundled skill, keeping the
portable source unchanged. From this plugin directory inside a Talus checkout,
refresh the bundled copy and check it:

```bash
npm ci --ignore-scripts
npm run sync-skills
npm run check-skills
npm test
npm pack
```

`npm test` checks the plugin; it does not validate your deployed Talus instance.
`npm pack`
creates `dsh-plugin-talus-0.3.1.tgz`; this package has not been published to npm.
Install the archive directly (replace the example with its absolute path):

```bash
dsh plugin --profile web add /absolute/path/dsh-plugin-talus-0.3.1.tgz
```

The archive installation installs its runtime dependencies. You can also extract
it, run `npm install --omit=dev --ignore-scripts` inside the resulting `package/`
directory, then install that directory by its absolute path. The archive includes the skill,
[file reference](skills/talus/references/files.md), and
[monitoring reference](skills/talus/references/metrics.md).

The provider loads only this package's bundled `skills/` directory and does not
watch it for changes. Refresh and reinstall the complete plugin when updating
the skill; restart the profile to load the new files.
