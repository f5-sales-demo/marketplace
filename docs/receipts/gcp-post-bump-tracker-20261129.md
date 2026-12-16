# Generate tracker after final plugin versions

Issue: <https://github.com/f5-sales-demo/marketplace/issues/1559>.
Delivery remains draft: <https://github.com/f5-sales-demo/marketplace/pull/1698>.

CI run 46282778004 failed the canonical presentation tracker check on commit
`e0997429ff0a9d917d539c8b2ec2a5691a121ddf`. The local commit hook had bumped
GCloud to 1.7.110 after tracker generation, invalidating its manifest
fingerprints. The original failure log remains retained privately.

The repository hook now regenerates and stages the tracker after final version
changes. It refuses unstaged tracker edits before either writer runs, and a
generator failure stops the commit. Unrelated changes skip generation.
Existing source and installed runtime bytes remain unchanged by this repair.

Five behavior cases first produced four failures and one pass; all five now
pass. Existing version/changelog regressions, ShellCheck, shfmt, Ruff,
Pylint 10/10 and Mypy pass. Both the supported tracker writer and a separate
read-only check pass 474 assertions across 22 plugins, 316 surfaces and
2,686 tasks. Disposable fixtures and validation scratch are independently absent.

Fresh current-head CI remains required. Full GCP lifecycle, networking,
guest/traffic/recovery/cleanup, review, publication and published user
installation acceptance remain unfinished.
