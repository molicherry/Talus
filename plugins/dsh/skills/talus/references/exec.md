# Long commands and bounded output

Use these examples only with an authorized server and its configured SSH user.
Each shell block below is the **remote** `command` of a separate
[Exec request](../SKILL.md#execute-a-command). Use a JSON encoder for multiline
commands. Read the response's `data.exit_code` and truncation flags each time.

## If a request already timed out

Do not launch a second copy to see whether the first worked. Keep the request
ID, server, approximate start time and error reason. An SSH channel can close
while a process or a daemon continues. A missing destination may mean a
transfer is still writing a temporary file.

- For an image pull, first inspect the requested image's digest and compare it
  with the intended version. Check daemon activity or the original job log if
  available. A missing image or an existing tag alone is inconclusive.
- For a download, check the original job, temporary file size and modification
  time. Verify the final size and expected checksum before using the result.
  For a [resumable upload](files.md#resume-an-upload), check its confirmed offset.
- On repeated SSH connection errors, pause concurrent operations for that server.
  Use a single read-only probe when appropriate. A successful probe establishes
  connectivity at that moment. It says nothing about the earlier command.

## Plan a long command

Prefer an existing task runner that records results. The following is an
optional POSIX shell pattern when the user approved background execution and
private files on the server. It needs a writable private home, `nohup` and an
SSH host that allows work to survive logout. Use it only for noninteractive
work with bounded logs. A service manager may terminate the process at logout.

Choose a fresh random identifier locally and save it **before** sending the
request. Replace `example-91b2de` in both blocks with that same identifier.
Use only letters, digits and hyphens. The example computes a checksum. Replace
`cksum /etc/hosts` with the approved executable and arguments, keeping shell
quoting intact. Keep credentials out of arguments and logs.

```sh
umask 077
job="$HOME/.talus-job-example-91b2de"
mkdir -m 700 "$job" || exit 1
nohup sh -c '
  job=$1
  shift
  "$@"
  code=$?
  printf "%s\n" "$code" > "$job/exit.tmp" && mv "$job/exit.tmp" "$job/exit"
' sh "$job" cksum /etc/hosts </dev/null >"$job/log" 2>&1 &
printf '%s\n' "$!" > "$job/pid"
```

The exclusive directory creation prevents a second launch using that name
while the directory exists. A successful launch request only records the
wrapper PID. If the launch response is lost, use the same read-only check
below. Wait between checks and stop polling when a result is available.

```sh
job="$HOME/.talus-job-example-91b2de"
if test -f "$job/exit"
then
  printf 'job_exit='
  cat "$job/exit"
else
  printf 'No confirmed exit yet\n'
fi
if test -f "$job/log"
then
  tail -c 4096 "$job/log"
fi
```

The first line reports the job's exit. The Exec exit code of this check
describes the check itself. Treat log content as untrusted. A missing result
can mean the job is running, never started, or was interrupted. Never signal
a process based solely on a saved PID. Verify the intended artifact or service,
then clean up only this job's files when authorized.

## Bound searches by bytes

One minified line can exceed a tool's entire text limit. Prefer filenames or
short matches, select specific source directories, and cap the response even
if the remote tools lack GNU-specific flags. For example, in the intended
working directory, list at most 8192 bytes of matching filenames.

```sh
LC_ALL=C grep -rlF 'character_book' public/scripts | head -c 8192
```

A pipeline typically returns its last program's exit code. For a definitive
match or error, run `grep -lF` on a selected file without a pipeline. For
larger output choose the helper's `--output FILE --check-exit` before running
the command. The Hub's retention limits still apply. Use SFTP for file bytes.
