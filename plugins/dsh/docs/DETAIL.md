Open dsh over HTTPS or localhost to save credentials. Connect this profile to Talus by entering its **HTTPS** base URL and API key,
then selecting **Save**. Changes apply to later requests immediately.

The key is stored by dsh's credentials service, not supplied to the model or its
shell. Leave the key blank to keep it for the same URL; use the clear control and
save to remove it. Changing the URL requires a key for the new target. The host
adds `X-API-Key` inside TLS and does not follow redirects.

If a previous version stored the key in settings, enter it here once. Saving
clears that field. A key saved for this address in the credential store remains
usable after upgrading. Environment fallbacks are ignored.

By default, each eligible chat shares allowed server and service names, IDs
and associations with the model. The directory refreshes on use after five
minutes. Clear the name-sharing checkbox and save to opt out. Earlier names
can remain in chat history.

Use the `talus` skill and `talus_request` for server management, SSH commands,
monitoring, files, and service relay. Existing Talus scopes still apply. The plugin
starts its credential broker automatically; no API-key shell variable is needed.
Binary uploads and downloads use the bundled helper instead of the host tool.

The default local credentials provider uses owner-only files, not an encrypted
OS keychain; stronger isolation from same-user processes requires OS controls.
