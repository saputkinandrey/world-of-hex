# Streaming failure and memory diagnosis

Historical December 3 report. The user's December 4 stability requirements
supersede this report's conservative launcher-stop policy; see
[STABILITY.md](STABILITY.md). Observations below remain as historical data.

2026-12-03, Europe/Kiev. Same IQ1_M file and official llama.cpp b12948
(`18264f8ee545896fbca793f5ddeb48b4e53d5d4b`) throughout. No model, quantization,
backend, CUDA runtime or driver replacement; no inference timeout increases.

## Root cause and original log

The launcher deliberately terminated a live server for falling below its
768 MiB available-RAM threshold. The UI's resume error was a consequence of
the interrupted stream, rather than evidence of a Kimi architecture crash.

The original launcher session reported:

```text
Memory safety stop: only 614 MiB RAM available.
```

The corresponding native server log:

```text
1.30.526.906 I slot launch_slot_: id  0 | task 0 | processing task, is_child = 0
1.42.755.361 I slot print_timing: ... n_tokens = 64, progress = 0.65 ... 5.23 tokens per second
1.45.539.966 W srv          stop: cancel task, id_task = 0
1.48.070.145 I srv    operator(): operator(): cleaning up before exit...
```

After shutdown no llama-server process remained. During graceful shutdown a
process and even `/health: ok` can briefly coexist with a 503 response; that is
not evidence that the server remains usable after the stop completes.

The original CPU-MoE profile kept 9891 MiB of experts on the host while also
allocating a 2048 MiB GPU expert cache. Real prompts touched more of those host
weights than the repetitive synthetic benchmark. The process working set grew
until the guard intervened. Reducing context alone did not solve this.

An un-mapped hybrid trial also exposed a 5932 MiB shared-GPU host-buffer peak.
Bypassing CUDA host buffers with `--no-host` reduced this to about 80 MiB and
allowed the same short request to finish with the original guard intact.
This is a working launch-profile correction, not a claim that a llama.cpp
allocator defect was proven or patched.

## API checks without the browser

Each probe used the original embedded chat template, temperature 0, seed 42,
reasoning effort low, max_tokens 32, and `What is 2 + 2? Reply briefly.`

| Trial                                                     | Result                                                      | Sampled minimum available RAM |
| --------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------: |
| Original CPU MoE, context 2048, microbatch 32, non-stream | HTTP 503 shutdown                                           |                       259 MiB |
| CPU MoE, microbatch 8, non-stream                         | HTTP 503 shutdown                                           |                       420 MiB |
| CPU MoE, microbatch 8, streaming                          | HTTP 200 then SSE error 503; no DONE                        |                       581 MiB |
| CPU MoE, context 1024, microbatch 8                       | HTTP 503 shutdown                                           |                       423 MiB |
| Hybrid first 16 CPU blocks, mmap, context 1024            | HTTP 503 shutdown                                           |                       635 MiB |
| Same hybrid, load mode none                               | HTTP 503 shutdown; shared GPU peak 5932 MiB                 |                       617 MiB |
| Same hybrid, load mode none + no-host                     | HTTP 200, completed output, health ok                       |                      1483 MiB |
| Fixed profile, streaming                                  | HTTP 200, token deltas, finish_reason stop, DONE, health ok |                      1732 MiB |

Samples are not synchronized with the launcher's separate counter reads; a
sampled minimum can be lower than its recorded trigger threshold during cleanup.
Background application/cache state also varies between runs.

Successful response excerpt:

```json
{
    "finish_reason": "stop",
    "message": {
        "role": "assistant",
        "content": "",
        "reasoning_content": "2+2=4"
    }
}
```

This model ended its short response inside the reasoning block. Clients must
display `reasoning_content`; empty `content` alone does not mean no inference
occurred. The streaming test received the corresponding reasoning deltas and
the final `[DONE]` marker.

| Fixed API test | Prompt tokens | Generated tokens | Prompt speed | Generation speed | Request time |
| -------------- | ------------: | ---------------: | -----------: | ---------------: | -----------: |
| Non-stream     |           101 |                9 |     2.03 t/s |         1.74 t/s |      54.57 s |
| SSE            |           101 |                9 |     1.98 t/s |         1.83 t/s |      55.78 s |

SSE first event: 51.66 seconds. Native logs showed forward prompt-processing
progress; the server was computing during that delay. No timeout was raised to
hide a stalled process.

## CLI check

Official llama-cli, single turn, same fixed profile and max 32 generated tokens,
printed `[Start thinking]` followed by `2+2=4` and exited with code 0.
Native timings: prompt 2.00 t/s, generation 1.83 t/s. Total CLI wall time including
loading was 74.07 s; minimum available RAM was 1712 MiB.

In this release llama-cli starts its own native server child. The final CLI
telemetry follows that compute child, not just the light client process.
The same 768 MiB RAM guard was applied to the CLI diagnostic.

## Browser check

The original `Сколько будет 2+2` question was regenerated in the same browser
conversation. It completed without the resume error and visibly displayed
`Ответ: 4.` with a separate collapsible Reasoning block. The UI showed 27
generated tokens and returned to an idle Send control. The previous failed
message version remained available in the conversation's version history.

Native timing for this exact UI request: 98 prompt tokens in 50.00 s (1.96 t/s),
27 generated tokens in 14.64 s (1.78 t/s), total compute time 64.65 s. The UI's
own badge rounded/reported generation at 1.84 t/s; native server timings are the
reference used here.

The UI monitor sampled the latter part of this request: minimum available RAM
1185 MiB, process working set peak 6343 MiB, whole-adapter VRAM peak 5563 MiB,
shared GPU peak 80 MiB, page output zero. Pagefile usage declined from 2629 to
2619 MiB during those samples. It was not a measurement of every startup peak.
The server remained alive through completion and was initially left running
with the same guard. Later, while idle, the launcher stopped it for sustained
system page output. This preserves the distinction between a successful short
generation and proven long-running stability with all background applications.

```text
2026-12-03T14:31:05.9863399Z [LAUNCHER] stopping pid=26508 reason=Memory safety stop: sustained system page output. See BENCHMARK.md for counter limitations.
4.46.386.254 I srv    operator(): operator(): cleaning up before exit...
```

The 2-second final health probe timed out during that shutdown; no request was
still computing, as the native log already showed `stop processing` and no new
task. The process then exited. No timeout increase or memory-guard bypass was
used. The final state is stopped; reducing background memory use is still needed
for a useful long-running session under the original safety conditions.

## Fix and scope

Current config: context 1024, batch 64, microbatch 8, 4 threads, 99 eligible GPU
layers, first 16 blocks' experts on CPU, expert cache 0, RAM prompt cache 0,
context checkpoints 0, load mode none, no-host true, Flash Attention auto.

The startup script now reads the load-mode/host-buffer settings from config and
persists launcher start/stop reasons with UTC timestamps and PID in
`results/launcher.events.log`. Server errors remain in the native server log;
exceptions are still raised. Existing benchmark callers continue to use their
own monitoring; normal launches retain the 768 MiB/8-second page-output guards.
No guard threshold was lowered or disabled.

The verified profile uses CPU model buffers of 5851.12 MiB and GPU model buffers
of 4812.99 MiB; compute buffers were 3.60 MiB on CUDA and 1.48 MiB on CUDA_Host.
These buffer sizes are not the same as whole-process RAM/whole-adapter VRAM.

## Memory and pagefile measurement limits

Fixed non-stream peak process working set: 6348 MiB. Shared GPU peak: 80 MiB.
SSE working set: 6348 MiB; available RAM stayed at or above 1732 MiB in that run.
Full adapter VRAM and per-second counters are saved in the memory artifacts.
During sampled SSE generation, page output was zero and pagefile usage remained
2542 MiB. Large page-input counts in mmap trials include GGUF file faults and
cannot be labeled pagefile traffic.

Exact per-file ETW attribution was attempted with the built-in WPR DiskIO
profile, but Windows returned Access is denied (0x80070005). The available
counters therefore establish no sustained sampled page output or pagefile
growth in the successful short test, not zero pagefile I/O for every process.
The 4 GiB free-RAM goal and arbitrary long conversations remain unproven.

A diagnostic control lowering the RAM guard was rejected by automatic safety
review because of possible system-wide paging/disruption. It was not executed;
the successful alternative above preserved the original safety thresholds.

## Other applications occupying RAM

Snapshot taken with llama-server stopped. Values are summed private resident
working sets, not committed virtual memory or an exact promise of RAM reclaimed.

| Application group      | Private resident RAM | Private committed memory |
| ---------------------- | -------------------: | -----------------------: |
| Chrome (20 processes)  |             1238 MiB |                 2759 MiB |
| ChatGPT (15 processes) |              719 MiB |                 1701 MiB |
| Discord                |              452 MiB |                 1629 MiB |
| ChatGPT Classic        |              231 MiB |                 1509 MiB |
| Steam + steamwebhelper |              150 MiB |                 1556 MiB |
| Telegram               |               60 MiB |                 1057 MiB |
| CurseForge             |               59 MiB |                  477 MiB |

Chrome + Discord + ChatGPT Classic + Steam account for about 2071 MiB (2.02 GiB)
of private resident RAM. Closing unused instances is the largest measured
opportunity without touching the current ChatGPT session. No applications were
terminated. Memory Compression (356 MiB), Windows services and security
processes are system memory, not proposed cleanup targets. Kernel nonpaged and
resident paged pools were about 696 and 411 MiB respectively.

The idle snapshot had 7803 MiB available RAM and a 2414 MiB pagefile allocation
in use. Committed memory is not the amount currently resident in physical RAM;
for example closing Telegram cannot be assumed to free its full 1057 MiB commit
from physical RAM when only about 60 MiB is privately resident.

## Upstream review and reproducibility

The [model implementation](https://github.com/ggml-org/llama.cpp/blob/18264f8ee545896fbca793f5ddeb48b4e53d5d4b/src/models/kimi-linear.cpp)
recognizes this 27-block architecture. No CUDA assertion, NaN report or native
crash was observed in this repro; the logs show explicit cancellation/shutdown.

[Issue 30951](https://github.com/ggml-org/llama.cpp/issues/30951) describes an
IQ1_M CUDA cuBLAS numerical overflow on another architecture (gpt-oss) for
microbatches above 8. It motivated the microbatch control; it is not established
as the cause here, since the RAM-guard failure persisted at microbatch 8.
[Issue 31232](https://github.com/ggml-org/llama.cpp/issues/31232) reports the same
UI resume wording on a different small CPU model, illustrating that the string
alone does not diagnose model support.

The pinned [chat service](https://github.com/ggml-org/llama.cpp/blob/18264f8ee545896fbca793f5ddeb48b4e53d5d4b/ui/apps/chat/src/lib/services/chat.service.ts)
raises `Stream resume produced no new bytes, giving up` when a replay finishes
without progress. In this case the original compute owner had been stopped by
the launcher. [MoE cache documentation](https://github.com/ggml-org/llama.cpp/blob/18264f8ee545896fbca793f5ddeb48b4e53d5d4b/docs/moe-cache.md)
also distinguishes pinned host weights from mmap-backed weights.

Local end-to-end regression probes and logs are retained in the explicitly
marked, Git-ignored `results/diagnosis-20261203/` directory. `probe.ps1` previously
returned failure on the real short chat route; the fixed JSON/SSE runs returned
success. To repeat without lowering any memory guard:

```powershell
./results/diagnosis-20261203/probe.ps1 -Label repeat-json -Context 1024
./results/diagnosis-20261203/probe.ps1 -Label repeat-sse -Context 1024 -Stream
./results/diagnosis-20261203/cli-probe.ps1 -Context 1024
```

Stop the normal server before these probes. They start and stop their own model
process and save configuration, response bytes, telemetry and native logs.
