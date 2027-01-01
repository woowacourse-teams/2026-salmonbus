"""Migrate an independently pinned serving release into a NEW directory.

Use --expected-sha256 from the trusted deployment record, never from the input
itself. Keep the printed base approval in deployment configuration only. For a
transfer release, replay the inactive candidate before prepare_transfer_bundle.
"""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from confirmed_serving_verification import checked_routes, verify_extended, verify_receipt
from prepare_serving_bundle import CHECKS, digest

SOURCE = 'verification-source-manifest.json'
PROOFS = {f'{prefix}-{check}.json' for check in CHECKS for prefix in ('verification', 'evidence')}
PROFILE = 'les-confirmed-closure-v2'
FIELDS = {
    'manifest.json': dict(schema='les-inference-bundle-v1', model='les-gate-base-and-pool',
                          input_profile=PROFILE, training_variant='causal-les-donkey-routeband-v1'),
    'feature-contract.json': dict(schema='les-feature-contract-v1', input_profile=PROFILE,
                                  label_version='les-confirmed-routeband-v2'),
    'statistics-manifest.json': dict(schema='les-statistics-v1'),
    **{name: dict(schema='les-numeric-hgb-v1') for name in ('gate.json', 'base.json', 'pool.json')},
    **{name: dict(schema='les-reference-cases-v1') for name in ('golden.json', 'boundaries.json')},
}


def unique_keys(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError('Duplicate JSON key')
    return obj


def parse(raw):
    return json.loads(raw, object_pairs_hook=unique_keys)


def encode(value):
    return (json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + '\n').encode()


def checked(directory, name, expected):
    path = directory / name
    if (directory.is_symlink() or Path(name).name != name or not name.endswith('.json')
            or path.is_symlink() or not path.is_file()):
        raise ValueError('Invalid bundle path: ' + name)
    raw = path.read_bytes()
    if digest(raw) != expected:
        raise ValueError('Digest mismatch: ' + name)
    return raw


def rename_identifiers(name, raw):
    """Only replace exact top-level values. Keep numeric literals byte-for-byte."""
    fields = FIELDS.get(name, {'input_profile': PROFILE} if name.startswith('statistics-') else {})
    if b'les-' in raw or b'LES_' in raw:
        obj = parse(raw)
        for key, old in fields.items():
            if obj.get(key) == old:
                new = old.replace('les-', 'alighting-')
                raw = raw.replace(json.dumps(old).encode(), json.dumps(new).encode())
                obj[key] = new
        if b'les-' in raw or b'LES_' in raw or parse(raw) != obj:
            raise ValueError('Unexpected legacy identifier in ' + name)
    return raw


def convert_inputs(directory, source):
    if source['serving_ready'] is not False or source['schema'] != 'alighting-inference-bundle-v1':
        raise ValueError('Expected an inactive inference bundle')
    contents = {}
    for name, expected in source['files'].items():
        if name == 'manifest.json' or name.startswith(('verification-', 'evidence-')):
            raise ValueError('Unexpected proof or manifest in inactive inputs')
        contents[name] = rename_identifiers(name, checked(directory, name, expected))
    return contents


def verified_proofs(directory, files, source, previous, contents):
    routes = checked_routes(contents)
    if not routes:
        raise ValueError('Expected confirmed routes')
    proofs = {name: checked(directory, name, files[name]) for name in PROOFS}
    for check in CHECKS:
        receipt = parse(proofs[f'verification-{check}.json'])
        name = f'evidence-{check}.json'
        if (receipt['schema'] != 'alighting-serving-verification-v1' or receipt['check'] != check
                or receipt['status'] != 'PASS' or receipt['source_manifest_sha256'] != previous
                or receipt['feature_contract_version'] != 'alighting-online-v1'
                or receipt['evidence_file'] != name or receipt['evidence_sha256'] != files[name]):
            raise ValueError('Invalid historical verification: ' + check)
        evidence = parse(proofs[name])
        verify_receipt(check, receipt, evidence, previous, routes)
        if check == 'runtime_validation' and 'extended-hours.json' in contents:
            verify_extended(evidence['result'], previous, source['extended_verification_code_sha'],
                            routes, source.get('holiday_weekend_substitution_routes', []))
    return proofs


def write_bundle(output, manifest, contents):
    output.mkdir()
    for name, raw in contents.items():
        (output / name).write_bytes(raw)
    manifest['files'].update({name: digest(raw) for name, raw in contents.items()})
    raw = encode(manifest)
    (output / 'manifest.json').write_bytes(raw)
    return digest(raw)


def convert_base(directory, raw, output):
    renamed = rename_identifiers('manifest.json', raw)
    release = parse(renamed)
    previous = release['runtime']['source_manifest_sha256']
    files = release['files']
    original = checked(directory, SOURCE, previous)
    source = parse(rename_identifiers('manifest.json', original))
    if (release['serving_ready'] is not True or files.get(SOURCE) != previous
            or set(files) != set(source['files']) | PROOFS | {SOURCE}
            or any(files[name] != sha for name, sha in source['files'].items())
            or any(release.get(k) != v for k, v in source.items() if k not in ('serving_ready', 'pending', 'files'))):
        raise ValueError('Serving release differs from its verified inputs')
    contents = convert_inputs(directory, source)
    proofs = verified_proofs(directory, files, source, previous, contents)
    source['files'] = {name: digest(data) for name, data in contents.items()}
    if source == parse(original) and renamed == raw:
        raise ValueError('No identifiers to migrate')
    contents[SOURCE] = encode(source)
    release['runtime']['source_manifest_sha256'] = digest(contents[SOURCE])
    contents.update(proofs)
    return write_bundle(output, release, contents), previous


def convert_candidate(directory, output, top, parent):
    raw = checked(directory, 'manifest.json', top['candidate_sha256'])
    candidate = parse(rename_identifiers('manifest.json', raw))
    contents = convert_inputs(directory, candidate)
    receipt = contents['transfer-receipt.json']
    previous = top['base_sha256']
    if (candidate['parent_manifest_sha256'] != previous or parse(receipt)['parent_manifest_sha256'] != previous
            or receipt.count(previous.encode()) != 1):
        raise ValueError('Candidate refers to a different parent')
    candidate['parent_manifest_sha256'] = parent
    contents['transfer-receipt.json'] = receipt.replace(previous.encode(), parent.encode())
    write_bundle(output, candidate, contents)


def migrate(directory, output, expected_sha256):
    if output.exists() or output.is_symlink() or output.resolve().is_relative_to(directory.resolve()):
        raise ValueError('Choose a new output directory outside the source')
    raw = checked(directory, 'manifest.json', expected_sha256)
    top = parse(raw)
    with TemporaryDirectory(dir=output.parent) as tmp:
        stage = Path(tmp) / 'converted'
        if top['schema'] == 'alighting-transfer-serving-v1':
            evidence = checked(directory, 'transfer-evidence.json', top['evidence_sha256'])
            if top['serving_ready'] is not True or parse(evidence)['candidate_sha256'] != top['candidate_sha256']:
                raise ValueError('Unverified transfer candidate')
            stage.mkdir()
            base = checked(directory / 'base', 'manifest.json', top['base_sha256'])
            parent, previous = convert_base(directory / 'base', base, stage / 'base')
            convert_candidate(directory / 'candidate', stage / 'candidate', top, parent)
        else:
            parent, previous = convert_base(directory, raw, stage)
        stage.rename(output)
    return f'{parent}:{previous}'


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--expected-sha256', required=True)
    args = parser.parse_args()
    print('MODEL_BUNDLE_IDENTIFIER_MIGRATION=' + migrate(args.source, args.output, args.expected_sha256))
