"""Offline request and source bindings used by the provider sampler."""

import hashlib
import os
from pathlib import Path

import pytest

from plugins.terraform.scripts import gcp_provider_reader as reader


@pytest.mark.parametrize(
    "replacement", ["request", "source", "ancestor", "request-bytes"]
)
def test_warm_provider_input_guard_refuses_identity_and_path_replacement(
    tmp_path, replacement, monkeypatch
):
    """Same bytes and an alias to an original directory cannot satisfy the guard."""
    request = tmp_path / "request.private.json"
    request.write_bytes(b"{}")
    request.chmod(0o400)
    ancestor = tmp_path / "original"
    parent = ancestor / "sources"
    parent.mkdir(parents=True, mode=0o700)
    source = parent / "provider.py"
    source.write_bytes(b"pass\\n")
    binding: reader.ProviderInputBinding = {
        "path": str(source),
        "expectedIdentity": reader.identity(source.lstat()),
        "expectedParentIdentity": reader.identity(parent.lstat()),
        "sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
    }
    request_identity = reader.identity(request.lstat())
    verify = reader.bind_provider_input_verifier(
        request,
        hashlib.sha256(request.read_bytes()).hexdigest(),
        request_identity,
        [binding],
        verify_every_byte=False,
    )
    verify()
    if replacement == "ancestor":
        displaced = tmp_path / "displaced"
        ancestor.rename(displaced)
        ancestor.symlink_to(displaced, target_is_directory=True)
    elif replacement == "request-bytes":
        before = request.stat()
        request.chmod(0o600)
        request.write_bytes(b"[]")
        request.chmod(0o400)
        os.utime(request, ns=(before.st_atime_ns, before.st_mtime_ns))
        original_identity = reader.identity

        def coarse_identity(value):
            if os.path.samestat(value, before):
                return request_identity
            return original_identity(value)

        monkeypatch.setattr(reader, "identity", coarse_identity)
    else:
        target = request if replacement == "request" else source
        successor = tmp_path / "same-bytes"
        successor.write_bytes(target.read_bytes())
        successor.chmod(target.stat().st_mode & 0o777)
        successor.replace(target)
    with pytest.raises(ValueError, match="Original"):
        verify()


def test_warm_input_guard_compares_live_source_stats_without_string_conversion(
    tmp_path, monkeypatch
):
    """Keep live identity and request-byte checks in each hot verification."""
    request = tmp_path / "request.private.json"
    request.write_bytes(b"{}")
    request.chmod(0o400)
    source = tmp_path / "provider.py"
    source.write_bytes(b"pass\n")
    source_stat = source.lstat()
    binding: reader.ProviderInputBinding = {
        "path": str(source),
        "expectedIdentity": reader.identity(source_stat),
        "expectedParentIdentity": reader.identity(tmp_path.lstat()),
        "sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
    }
    verify = reader.bind_provider_input_verifier(
        request,
        hashlib.sha256(request.read_bytes()).hexdigest(),
        reader.identity(request.lstat()),
        [binding],
        verify_every_byte=False,
    )
    verify()
    identity = reader.identity
    inspected = []

    def track(value):
        inspected.append(value.st_ino)
        return identity(value)

    monkeypatch.setattr(reader, "identity", track)
    verify()
    assert request.stat().st_ino in inspected
    assert source_stat.st_ino not in inspected
    source.write_bytes(b"changed source bytes\n")
    with pytest.raises(ValueError, match="Original admitted provider input"):
        verify()


def test_warm_provider_guard_shares_the_request_stat_with_its_byte_check(
    tmp_path, monkeypatch
):
    """Repeated source verification hashes the request using its first stat."""
    request = tmp_path / "request.private.json"
    request.write_bytes(b"{}")
    request.chmod(0o400)
    verify = reader.bind_provider_input_verifier(
        request,
        hashlib.sha256(request.read_bytes()).hexdigest(),
        reader.identity(request.lstat()),
        [],
        verify_every_byte=False,
    )
    verify()
    original = Path.lstat
    reads = []

    def count(path):
        if path == request:
            reads.append(path)
        return original(path)

    monkeypatch.setattr(Path, "lstat", count)
    verify()
    assert len(reads) == 2
