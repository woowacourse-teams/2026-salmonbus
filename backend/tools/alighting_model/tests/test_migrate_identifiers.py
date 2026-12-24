"""Synthetic migration inputs. No production model or replay data is required."""
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from confirmed_serving_verification import CONTRACT, PROFILE
from migrate_identifiers import migrate, rename_identifiers
from prepare_serving_bundle import CHECKS, digest


def write(directory, name, data):
    raw = json.dumps(data).encode()
    (directory / name).write_bytes(raw)
    return digest(raw)


def read(directory, name='manifest.json'):
    return json.loads((directory / name).read_bytes())


class IdentifierMigrationTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / 'original'
        self.root.mkdir()
        self.base = self.root / 'base'
        self.base.mkdir()
        self.output = self.root.parent / 'converted'
        routes = ['3330']
        files = {
            'base.json': dict(schema='les-numeric-hgb-v1', weights=[1.25]),
            'feature-contract.json': dict(schema='les-feature-contract-v1', **CONTRACT),
            'statistics-manifest.json': dict(schema='les-statistics-v1', routes=routes),
            'statistics-3330.json': dict(input_profile='les-confirmed-closure-v2'),
        }
        self.source = dict(schema='les-inference-bundle-v1', model='les-gate-base-and-pool',
                           input_profile='les-confirmed-closure-v2', serving_ready=False,
                           files={n: write(self.base, n, v) for n, v in files.items()})
        self.previous = write(self.base, 'verification-source-manifest.json', self.source)
        self.release = dict(self.source, serving_ready=True, files=dict(self.source['files']),
                            runtime=dict(source_manifest_sha256=self.previous, routes=routes))
        self.release['files']['verification-source-manifest.json'] = self.previous
        numeric = dict(rows=1, max_absolute_difference=[0] * 6)
        common = dict(passed=True, bundle_manifest_sha256=self.previous)
        runtime = dict(**common, runtime_calculation_version='alighting-online-capacity-snapshot-v2')
        worker = dict(**runtime, runtime_capacity_policy='vehicle-capacity-snapshot-v1',
                      runtime_label_version='alighting-confirmed-capacity-snapshot-v3',
                      routes=[dict(route='3330', passed=True, cases=1, settled_targets=2, failures=[],
                                   max_feature_difference=0, max_prediction_difference=0, max_label_difference=0)])
        results = {
            'feature_parity': (2, {**common, 'golden.json': numeric, 'boundaries.json': numeric}),
            'runtime_validation': (1, dict(**runtime, routes=routes, mode='candidate', input_profile=PROFILE,
                                           verified_cases=1)),
            'historical_replay': (1, worker),
            'settlement': (2, worker),
        }
        for check, (cases, result) in results.items():
            name = f'evidence-{check}.json'
            evidence = dict(schema='alighting-confirmed-serving-evidence-v1', routes=routes,
                            verified_cases=cases, result=result)
            sha = write(self.base, name, evidence)
            receipt = dict(**CONTRACT, schema='alighting-serving-verification-v1', routes=routes,
                           feature_contract_version='alighting-online-v1', status='PASS', check=check,
                           source_manifest_sha256=self.previous, verified_cases=cases,
                           evidence_file=name, evidence_sha256=sha)
            self.release['files'][name] = sha
            name = f'verification-{check}.json'
            self.release['files'][name] = write(self.base, name, receipt)
        self.expected = write(self.base, 'manifest.json', self.release)

    def test_preserves_original_evidence(self):
        approval = migrate(self.base, self.output, self.expected)
        release = read(self.output)
        self.assertEqual(approval, digest((self.output / 'manifest.json').read_bytes()) + ':' + self.previous)
        self.assertNotEqual(self.previous, release['runtime']['source_manifest_sha256'])
        self.assertEqual(release['runtime']['source_manifest_sha256'],
                         release['files']['verification-source-manifest.json'])
        self.assertEqual(read(self.output, 'base.json'), dict(schema='alighting-numeric-hgb-v1', weights=[1.25]))
        self.assertEqual(self.expected, digest((self.base / 'manifest.json').read_bytes()))
        for name, sha in release['files'].items():
            self.assertEqual(sha, digest((self.output / name).read_bytes()))
        for check in CHECKS:
            for prefix in ('verification', 'evidence'):
                name = f'{prefix}-{check}.json'
                self.assertEqual((self.base / name).read_bytes(), (self.output / name).read_bytes())

    def test_rejects_changed_weights_even_with_rehashed_manifest(self):
        self.release['files']['base.json'] = write(self.base, 'base.json', dict(weights=[2]))
        changed = write(self.base, 'manifest.json', self.release)
        for supplied in (self.expected, changed):
            with self.assertRaises(ValueError):
                migrate(self.base, self.output, supplied)
        self.assertFalse(self.output.exists())

    def test_rejects_unlisted_identifier_changes(self):
        for value in ('les-numeric-hgb-v2', 'les-numeric-hgb-v1'):
            with self.subTest(value=value), self.assertRaises(ValueError):
                rename_identifiers('base.json', json.dumps(dict(schema=value, other=value)).encode())

    def test_rejects_symlink_even_with_matching_digest(self):
        model = self.base / 'base.json'
        original = model.rename(self.root / 'base.json')
        model.symlink_to(original)
        with self.assertRaises(ValueError):
            migrate(self.base, self.output, self.expected)
        self.assertFalse(self.output.exists())

    def test_rejects_missing_receipt(self):
        del self.release['files']['verification-settlement.json']
        with self.assertRaises(ValueError):
            migrate(self.base, self.output, write(self.base, 'manifest.json', self.release))

    def test_refuses_existing_output(self):
        self.output.mkdir()
        with self.assertRaises(ValueError):
            migrate(self.base, self.output, self.expected)

    def test_rejects_replaced_evidence(self):
        name = 'evidence-settlement.json'
        self.release['files'][name] = write(self.base, name, {'passed': True})
        with self.assertRaises(ValueError):
            migrate(self.base, self.output, write(self.base, 'manifest.json', self.release))
        self.assertFalse(self.output.exists())

    def test_relinks_candidate_to_migrated_parent(self):
        candidate = self.root / 'candidate'
        candidate.mkdir()
        receipt = dict(parent_manifest_sha256=self.expected, routes={'3500': {'donors': ['3330']}})
        files = {n: write(candidate, n, read(self.base, n)) for n in self.source['files']}
        files['transfer-receipt.json'] = write(candidate, 'transfer-receipt.json', receipt)
        files['statistics-manifest.json'] = write(candidate, 'statistics-manifest.json',
                                                  dict(schema='les-statistics-v1', routes=['3330', '3500']))
        files['statistics-3500.json'] = write(candidate, 'statistics-3500.json', dict(input_profile=PROFILE))
        source = dict(self.source, parent_manifest_sha256=self.expected, files=files)
        sha = write(candidate, 'manifest.json', source)
        evidence = write(self.root, 'transfer-evidence.json', dict(candidate_sha256=sha))
        top = dict(schema='alighting-transfer-serving-v1', serving_ready=True, base_sha256=self.expected,
                   candidate_sha256=sha, evidence_sha256=evidence)
        output = self.output
        approval = migrate(self.root, output, write(self.root, 'manifest.json', top))
        self.assertEqual(set(p.name for p in output.iterdir()), {'base', 'candidate'})
        parent = digest((output / 'base/manifest.json').read_bytes())
        self.assertEqual(approval, parent + ':' + self.previous)
        self.assertFalse(read(output / 'candidate')['serving_ready'])
        for name in ('manifest.json', 'transfer-receipt.json'):
            self.assertEqual(read(output / 'candidate', name)['parent_manifest_sha256'], parent)
