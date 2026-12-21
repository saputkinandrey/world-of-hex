# Inference stability investigation

2026-12-04, Europe/Kiev. This supersedes the automatic memory-stop policy
described in the historical BENCHMARK.md and DIAGNOSIS.md. The model IQ1_M,
model file/hash, native llama.cpp b12948, CUDA runtime and driver are unchanged.
No user application is terminated by these tools. Speed is recorded only as
diagnostic evidence, not used as a pass/fail criterion.

## Launcher behavior

The old launcher stopped a working server on either available RAM below 768 MiB
or more than 256 system pages out/sec for eight seconds. Both criteria could
interrupt valid computation, including while idle. An unrelated monitor error
or a fixed loading timeout also led to forced cleanup.

The replacement separates the following observations:

| Observation                                   | Interpretation and action                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Low available physical RAM                    | Warning, not proof that an allocation or inference cannot continue.                                          |
| System page input/output                      | Warning; counters include file-backed faults and other applications. Not a process pagefile-I/O measurement. |
| Pagefile space occupied                       | A capacity snapshot, not evidence of active swapping or a frozen process.                                    |
| Native allocation error                       | Original log excerpt retained. A healthy server handling an error is not killed by the monitor.              |
| No observable progress and failed HTTP probes | Suspected stall, logged separately; not by itself a resource-exhaustion verdict.                             |
| Native process exit                           | Actual exit code and native error log are reported; the monitor does not invent a generic OOM explanation.   |
| Corroborated critical exhaustion              | Emergency shutdown only after combined evidence remains present for 30 seconds.                              |

Emergency evidence requires either nearly exhausted commit capacity (under
128 MiB) together with an OS low-memory signal or a native allocation error,
and sustained unresponsiveness/no progress; or an OS low-memory signal together
with repeated monitoring delays of at least ten seconds and failed HTTP probes.
These are protective policy gates, not a measurement proving a model cannot fit.
Available RAM, system page traffic, a failed probe or a stall warning alone
never triggers shutdown. Healthy computation is allowed to continue under
physical-memory pressure.

Normal and diagnostic launches use the same critical protection. `-Diagnostic`
additionally records RAM, commit headroom, process CPU, GPU dedicated/shared
memory, adapter VRAM, system paging/disk counters and probe latency throughout
loading, requests and idle. Warnings are visible in the console; detailed JSONL
is written to `results/session-<pid>.jsonl`. Optional counter failures retain
their error text. Windows-native memory observations remain separate from
optional WMI/GPU telemetry.

Unexpected monitor exceptions no longer force-stop a server. The error is
reported with its context and the user can still run stop.ps1. Only the
corroborated emergency path uses forced fallback after graceful shutdown times
out. Ordinary stop.ps1 sends Ctrl+C and does not force termination by default.
The historical performance benchmark retains its own conservative abort policy;
it must not be used to infer hardware impossibility or session stability.

## Regression checks

`resource-policy.test.ps1` covers low RAM alone, paging alone, a handled allocation
failure, a suspected stall without pressure, and responsive processing under
pressure. None becomes an automatic stop. A combined critical-exhaustion case
still produces emergency evidence. These are policy tests; no unsafe global
resource-exhaustion experiment is performed to exercise the emergency gate.

## Native allocation-failure control

A separate native llama-server process was placed in a Windows Job Object with
a 1024 MiB process-commit limit. It used the same model/backend, CPU-only loading
and load-mode none. This limited only that controlled child, not Windows or
other applications. The backend itself rejected a 11064130560-byte CPU buffer:

```text
ggml_backend_cpu_buffer_type_alloc_buffer: failed to allocate buffer of size 11064130560
llama_model_load: error loading model: unable to allocate CPU buffer
operator(): cleaning up before exit...
server_run_i: exiting due to model loading error
```

It exited with code 1 without a launcher memory stop. This demonstrates graceful
startup allocation-error handling, not a physical-RAM limit of this laptop and
not a guarantee that every possible CUDA/inference allocation error is recoverable.
Raw evidence: `results/stability-20261204/allocation-*`.

## Memory reduction investigation

The active placement keeps experts from the first 16 blocks on CPU, remaining
experts on GPU, expert cache disabled and no-host enabled. RAM prompt caching
and additional context checkpoints remain disabled. Batch 64/microbatch 8 and
four CPU threads are retained; no speed sweep is performed.

The none-loading control required approximately 11760 MiB private process
commit. Switching only the loading mode to mmap reduced it to approximately
5930-5960 MiB. Read-only GGUF-backed pages can be reclaimed without creating
private pagefile backing. This reduced commit pressure substantially; it does
not eliminate file reads or make all pages resident at once.
The backend warns that CPU tensor overrides with mmap may perform better with
load-mode none. That performance suggestion does not invalidate the observed
commit saving; the memory-safer measured mode is retained for this stability
test. The explicit placement also bypasses automatic free-VRAM fitting, which
is logged as a warning rather than a failed model load.

Context 4096 is used for the multi-turn test so previous answers plus a new
answer can fit. The context increase is for dialogue capacity, not throughput.
The Kimi cache was previously measured at only 15.75 MiB for context 2048,
whereas the weights occupy gigabytes. Reducing context or quantizing the cache
therefore cannot substitute for choosing appropriate weight placement/loading.
No KV-cache quantization or new CUDA allocation tuning is applied here.

A process-group snapshot during the long session measured the following summed
working sets and private commit. Working sets can share pages, so these are
priorities for user review, not an exact promise of RAM recovered on closing.

| Process group                   | Summed working set, MiB | Private commit, MiB |
| ------------------------------- | ----------------------: | ------------------: |
| llama-server                    |                    5557 |                5960 |
| Chrome (20 processes)           |                    2495 |                4063 |
| Discord (6 processes)           |                    1034 |                1902 |
| ChatGPT (15 processes)          |                     949 |                1795 |
| Steam web helpers (8 processes) |                     193 |                1247 |
| ChatGPT Classic (6 processes)   |                     163 |                1505 |

Unused Chrome tabs and Discord are the largest optional application candidates
in that snapshot. No application was closed. Windows services, antivirus and
memory compression are not proposed shutdown targets. Raw snapshot:
`results/stability-20261204/memory-processes-during-session.json`.

During diagnostic loading with mode none, physical RAM briefly fell to 243 MiB
yet the model finished loading and answered monitoring probes within milliseconds.
During the subsequent mmap workload, low RAM also coexisted with gigabytes of
commit headroom and responsive probes. Neither observation proves hardware
inability to infer. The OS low-memory notification is itself system-wide and
indicates physical pressure, not a failed model allocation.

## Meaningful session and idle test

The reproducible runner is `stability.ps1`, used against a diagnostic launch:

```powershell
# First PowerShell window:
./start.ps1 -Diagnostic -NoBrowser -Context 4096
# Second window:
./stability.ps1 -IdleMinutes 30
```

It records full streamed responses, requests, finish reasons, usage, timings,
conversation history and scenario results. It requires substantial completed
answers (at least 256 generated tokens), rather than treating a nine-token
arithmetic reply as a stability test. It sends a winter-preparedness planning
request, a critique in the same dialogue, waits 30 observed idle minutes, then
resumes that dialogue with an implementation schedule. It also tests user-style
stream cancellation and leaves the server available for manual stop testing.

The request wait follows native CPU/log/stream progress instead of killing a
request at an arithmetic-sized wall timeout. A no-progress test failure cancels
the test request and records its evidence; it does not kill the model process.
Idle sampling gaps over ten seconds are not counted toward the required 30
observed minutes. Wall duration and gaps are retained separately.

An initial unrestricted-reasoning test completed all 768 permitted tokens and
the SSE DONE marker on the same live server, but used the entire budget for
reasoning and did not provide a final plan. A 64-token reasoning-budget control
ended naturally after 73 tokens but provided only the requested terminal marker.
Those are output-completeness failures, not memory failures or server crashes.
Their raw results are retained. The main content-session checks use the native
reasoning-off request settings so the model is asked to provide the actual
long answer. Server/model defaults are not altered by those request parameters.

A further reasoning-off control generated 768 tokens of visible text and
completed its bounded API request, but degenerated into phrase repetition.
That output-quality issue is recorded separately from server stability. The
main bounded session therefore uses standard per-request repetition controls
(temperature 0.7, repeat penalty 1.1, DRY multiplier 0.8) and max_tokens 512.
A normal DONE stream ending at the configured token budget is an API completion,
not a launcher interruption. Natural EOS versus budget completion is retained
explicitly; neither is misrepresented as perfect instruction adherence.

### Observed session results

All of these checks used the same native process, PID 25072, context 4096,
IQ1_M and b12948. The first two requests and the successful retry after idle
contain the actual previous assistant messages in the conversation history.

| Request                                           | Generated tokens | Finish                     | SSE DONE | Wall seconds | Generation tokens/sec |
| ------------------------------------------------- | ---------------: | -------------------------- | -------- | -----------: | --------------------: |
| Village winter plan                               |              512 | length (configured budget) | yes      |       385.85 |                 1.663 |
| Critique in the same dialogue                     |              477 | stop (natural EOS)         | yes      |       638.40 |                 1.667 |
| Schedule after idle, retry following Windows wake |              484 | stop (natural EOS)         | yes      |       731.09 |                 1.644 |

The 30-minute idle interval retained PID 25072 and all health checks passed.
The first post-idle attempt was cancelled by the test after a Windows sleep,
as documented below; this is a successful retry, not a clean uninterrupted
first-attempt pass. The retry reused 384 cached prompt tokens and processed
855 additional tokens. No model process restart was needed to recover.

The user-style cancellation check closed the response after 16 content chunks;
the slot returned to idle in the following polling interval, and the process
stayed alive. Native evidence:

```text
114.05.798.440 W srv          stop: cancel task, id_task = 5172
114.06.393.835 I slot      release: id  0 | task 5172 | stop processing: n_tokens = 135, truncated = 0
```

Manual `stop.ps1` then stopped PID 25072 in 2.950 seconds using Ctrl+C, with no
forced fallback. The monitor reported a normal native exit, code 0. After stop,
available RAM was 6051 MiB, available commit 9485 MiB and adapter VRAM 706 MiB.
The server was subsequently restarted for the final API/browser checks.
Default context is now 4096, matching the tested dialogue profile.

### Final cold-start API and browser checks

The final monitored launch is PID 32572, context 4096, loaded in 18.01 seconds.
It includes the active-operation power request and throttled warning logging.
Direct `/v1/chat/completions`, stream false, max_tokens 32 returned HTTP 200,
nine tokens, natural stop and `reasoning_content: "2+2=4"`; health remained ok.
Request duration was 62.49 seconds, native generation rate 1.73 tokens/sec.

The embedded web UI then completed `What is 3 + 5? Reply briefly.` and displayed
`8`, without the stream-resume error. It processed 101 prompt tokens in 51.15
seconds and generated 12 tokens in 6.67 seconds. The UI displays 1.80 tokens/sec;
native timing reports 1.65 tokens/sec using 11 token intervals over that
duration, while the UI divides the full 12 tokens by it. Both observations are
retained, rather than substituting UI arithmetic for the native metric.

The UI Stop button was also exercised during the next prompt's processing.
The native server received cancel and released its slot 24.883 seconds later,
after completing the current batch; health remained ok. This is a verified
cancel with batch-granularity latency, not an instant compute stop:

```text
5.03.592.638 W srv          stop: cancel task, id_task = 129
5.28.475.252 I slot      release: id  0 | task 129 | stop processing: n_tokens = 64, truncated = 0
```

The final server remains available at http://127.0.0.1:8080 for user testing.
Use the existing UI Stop button for a request, or stop.ps1 for the server.
Raw final evidence: `final-api-*`, `final-web-check.json` and
`native-final-checks.stderr.log` under `results/stability-20261204/`.

Raw session evidence: `results/stability-20261204-113115/` (full request/SSE/result
files, saved dialogue, idle timing, original failed attempt and retry).
Resource and stop evidence: `results/stability-20261204/`.

### Resources throughout the substantive session

The sample window is 09:31:16-10:57:05 UTC, including the separately reported
Modern Standby gap. There are 756 processing samples, 676 scheduled-idle
samples, and 52 samples between requests. No sample in that window reports a
failed HTTP probe, allocation failure, critical-resource gate or counter error.
This is sampled evidence, not a claim about unobserved time during sleep.

| Measurement                         |   Processing | Scheduled 30-minute idle |
| ----------------------------------- | -----------: | -----------------------: |
| Process working set, MiB            |    4188-5627 |                4637-5520 |
| Process private commit, MiB         |    5957-5969 |        5959.973-5959.977 |
| Available physical RAM, MiB         |      47-1746 |                 472-2239 |
| Available commit, MiB               |    2553-4243 |                2223-4129 |
| Process dedicated GPU memory, MiB   |    5027-5029 |                     5027 |
| Process shared GPU memory, MiB      |           80 |                       80 |
| Whole-adapter VRAM, MiB             |    5357-5820 |                5324-5702 |
| System pagefile occupied, MiB       |    1990-3128 |                2661-3054 |
| System pages in/sec, sampled range  |      0-85190 |                 0-132450 |
| System pages out/sec, sampled range |      0-29086 |                    0-143 |
| HTTP probe mean / maximum, ms       | 1.20 / 31.15 |              1.19 / 5.91 |

Very low physical RAM coexisted with several GiB of commit headroom, working
inference and responsive probes. No real allocation failure occurred in the
main session; an inability of this hardware to run the tested profile is not
established. Private commit increased by less than 12 MiB across sampled
processing, and was effectively flat during idle. Neither is a guarantee
against memory growth in an arbitrarily long conversation.

Transport and process stability do not imply answer quality. The generated
plans/critique/schedule contain severe repetition and poor instruction
adherence, including in naturally completed answers. The repetition controls
did not solve this. The cause of that quality defect is not established here;
it is not attributed to RAM, a particular CUDA bug, or quantization without a
separate controlled investigation. This setup cannot be presented as a verified
high-quality assistant merely because the stability checks complete.

## Windows sleep and test-wait correction

The first idle interval completed with 1800.923 observed seconds, 1801.940 wall
seconds and no sampling gaps. The following inference was interrupted by Windows
Modern Standby: Kernel-Power event 506 at 10:20:47 UTC reports Idle Timeout;
event 507 at 10:40:49 UTC reports wake by mouse input. The monitor gap was
1193.411 seconds. The server did not exit or report an allocation failure.
The original test's 300-second no-progress wall check incorrectly included this
sleep and cancelled the request when execution resumed. The failed response,
status and original error are retained rather than relabeled as a clean pass.
The earlier 09:09-09:11 UTC sampling gap is also explained by matching
Kernel-Power 506/507 events in the expanded event query.

The test now records scheduler/suspend observation gaps separately and resets
the no-progress observation window after such a gap. It retains the same
300-second observed-progress check. A scoped Windows system/execution power
request keeps the machine awake during the diagnostic test. The launcher holds
that request only while loading or processing, and releases it on idle or exit.
It does not change the Windows power plan, display timeout or user-initiated
sleep behavior. AC power was verified during the retry. On battery, Windows
Modern Standby may end power requests five minutes after its sleep timeout;
this is not an unconditional anti-sleep guarantee.

`./stability.ps1 -ResumeDirectory ./results/stability-20261204-113115` retries
the post-idle request and cancellation checks from saved dialogue. It requires
the identical PID/start time and a completed 30-minute observed idle interval.
The retry uses a distinct result filename and preserves the failed attempt.
Raw events: `results/stability-20261204/power-events.json`.
Power-request lifecycle control: `power-request-control.json` in that directory.

References: [PowerSetRequest](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-powersetrequest),
[Modern Standby power policy](https://learn.microsoft.com/en-us/windows-hardware/design/device-experiences/prepare-software-for-modern-standby).

## Measurement limits and sources

Available physical RAM includes free and reclaimable standby pages. The native
commit observation is the calling monitor process's available commit capacity;
there is no memory limit configured for that monitor. Neither metric is a
direct process-specific pagefile-I/O counter. Win32_PageFileUsage records space
occupied, while system page-in includes GGUF mmap reads. Exact per-file ETW
tracing requires Windows permissions not present in the previous investigation.

Probe round trips and sampling delays are responsiveness proxies, not a claim
that every other application was manually tested. Sampling gaps are reported
instead of being silently treated as continuous measurement.
During the long run the user independently confirmed that Windows and other
applications remained normally responsive ("Da, rabotayut obychno"). This
observation is saved in `results/stability-20261204/user-responsiveness.json`.

Primary references:
[Windows MEMORYSTATUSEX](https://learn.microsoft.com/en-us/windows/win32/api/sysinfoapi/ns-sysinfoapi-memorystatusex),
[Windows resource notifications](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-creatememoryresourcenotification),
[pinned llama-server documentation](https://github.com/ggml-org/llama.cpp/blob/18264f8ee545896fbca793f5ddeb48b4e53d5d4b/tools/server/README.md).
