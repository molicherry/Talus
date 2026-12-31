### Connect to Talus

1. Open DSH over HTTPS or localhost. Enter this profile's **Talus HTTPS base URL**, such as `https://talus.example.com`. Keep any proxy prefix and omit `/api/v1`.
2. Enter a dedicated API key and save. For the first read-only check select just `servers:read` and one server. Keep the key out of chat.
3. Ask the agent to use `talus_request` to fetch servers and their status. For a service-only key ask for registered services instead.

### Name sharing

By default, all eligible chats receive the permitted server and service names, IDs and associations. The directory refreshes on use after five minutes. Clear the name-sharing checkbox and save to opt out. Earlier names may remain in chat history.

### Change a key

Leave the field blank to keep the key for the same URL. Use the clear option and save to remove it. Changing the URL requires a key for the new destination. Changes apply on the next request. Re-enter any key previously stored in plugin settings once. The plugin ignores environment fallbacks.

The host reads the key from its credentials service and adds `X-API-Key` to HTTPS requests without following redirects. The default local provider uses owner-only files. Processes sharing that user may still read them. Use separate accounts for stronger isolation.

### Commands and files

The plugin starts a local broker automatically. Check command exits and truncation flags. Verify the remote state after a timeout. Use the bundled helper on the DSH host for binary transfers. For resumption include `--upload-state` from the first attempt and keep that state file private.
