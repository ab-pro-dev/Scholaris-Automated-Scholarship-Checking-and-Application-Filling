# Chromium sandbox policy

`chromium.json` derives from [Moby's default seccomp policy](https://github.com/moby/profiles/blob/8c7b0d245fcc96dcb12ded02e1c2a976933cda90/seccomp/default.json) under the [Apache 2.0 license](LICENSE). The five rules marked Scholaris are local additions. Apply this profile only to the non-root Chromium container with all capabilities dropped and no new privileges.

Chromium needs to create user, PID and network namespaces and restrict its zygote filesystem. The added rules match three exact Linux clone flag combinations with SIGCHLD and one user namespace unshare flag. The chroot rule lets Chromium use its namespaced privilege inside the sandbox. The container receives no host chroot capability. The default clone3 fallback and restrictions on setns remain intact.

When updating Docker or Playwright, compare the upstream policy, review the five local rules and run the public smoke test from the repository root on the deployment host. Keep sandboxing enabled if startup fails and stop the rollout until the policy is compatible.

```bash
PUBLIC_SMOKE=1 bash infrastructure/scripts/check-browser-split.sh
```
