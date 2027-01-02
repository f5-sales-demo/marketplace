# KVM setup host capability verification

KVM 3.2.8 reports unavailable hardware when an Ubuntu 24.04 x86-64 host has
no KVM device and reports CPU flags without VMX or SVM, or when a container
has no exposed KVM device. The setup controller can load host modules.
Device exposure to the container is configured on the host. An existing
character device, inconclusive metadata, or advertised VMX or SVM on a host
that can load modules keeps the existing setup path.
[Implementation issue #2107](https://github.com/f5-sales-demo/marketplace/issues/2107)

## Read-only host observations

| Host | Observed capability |
| --- | --- |
| Managed ARM64 MacBook | Darwin reported Apple hypervisor support. Linux /dev/kvm was absent. |
| Personal ARM64 iMac | Darwin reported Apple hypervisor support. Linux /dev/kvm was absent. |
| Ubuntu 24.04.5 x86-64 NUC | The current user could read and write /dev/kvm. KVM_GET_API_VERSION returned 12. The CPU provided VMX and identified itself as GenuineIntel. |

The NUC system libvirt socket was listening. No VM was created by the KVM API
probe. The published MacBook and iMac candidate setup receipts document the
previous KVM 3.2.7 outcome. These observations verify hardware capability.
KVM service acceptance requires its own recorded workflow.
[Prior host qualification](../../PLUGIN-FEATURES.md#kvm-host-acceptance)

## Candidate checks

On isolated Ubuntu, Bun 1.5.0 passed 30 KVM tests on the frozen development
SDK xcsh 23.9.5 and 30 on the minimum SDK 23.5.1. Type checking, 71 controller
tests, 44 home-LAN tests, and seven shell and cache checks passed. The test
environment had no network access. Fixtures exercised Intel and AMD module
selection, a device becoming available, inconclusive device metadata, and
capability loss before the lock or bundle installation.

The xcsh 35.6.1 executable matched the published SHA-256 recorded in the
foundation receipt. In a disposable registry, its native status loaded the
KVM 3.2.8 candidate and returned unavailable/unsupported_host with guidance
to expose /dev/kvm. Native setup returned the guidance without prompting for
confirmation. Process tracing found zero controller or setup subprocesses and
no KVM controller state was created. The fixture and trace were removed.
[Runtime provenance](marketplace-2099-foundation-20270102.md)

## Native macOS preparation

The first published PR head used the candidate plugin archive at
daec26b1a555733bd03d701ec011bdc1c747b3e6. The MacBook's notarized Homebrew
xcsh 36.0.4 and the iMac's notarized xcsh 33.0.1 loaded the isolated candidate
and returned unavailable/unsupported_host. The MacBook stopped setup with
the Ubuntu requirement and zero effects. The older iMac runtime displayed a
confirmation for a plan with zero install commands. End-of-file dismissed
the prompt before any command ran. In a disposable follow-up fixture on
that runtime, rejecting plan preparation returned the Ubuntu requirement
before confirmation while preserving normal plugin status.
[Candidate PR #2112](https://github.com/f5-sales-demo/marketplace/pull/2112)
