# GCP observer image replacement

The November 30 Ubuntu observer image is now deprecated. Google identifies the December
5 image as its replacement; direct reads by family and immutable name independently
verified the replacement identity, READY status, x86-64 architecture and Ubuntu 24.04
family. The deprecated pin refused startup before Terraform submission.

Both observer image constants and their mapping fixtures now pin ubuntu-2404-noble-
amd64-v20261205, numeric identity 6594558923233974588. The immutable-name request,
project, identity, freshness and deprecation guards remain enforced. An explicit
deprecated-image rejection is included in the existing negative identity matrix.

The updated producer fixture first failed against the old pin, then passed after the
source update. All 218 selected Terraform observer/mapping/runner cases, 962 GCloud
cases with one existing skip, three type checks, runtime and catalog generation,
manifests, tracker checks passed. Fresh image, disk and guest evidence remains required
before live qualification.

The preceding unsubmitted campaign was independently disposed: zero native Terraform
apply submissions, absent state, all seven original groups closed and two rounds of 21
independent absences. Original failure and approval records remain unchanged. Its
reviewed creation is not replayed.

Raw metadata and original regression evidence remain private until the fresh replacement
image, disk and guest campaign is qualified and the first published installation is
verified.
