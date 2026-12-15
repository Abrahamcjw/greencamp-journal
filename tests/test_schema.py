"""SQLite checks for the D1 migration; run with python3 -m unittest discover -s tests."""
import json
import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = ROOT / 'migrations' / '0001_initial.sql'
DATE = '2026-12-04'


class SchemaTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.db.execute('PRAGMA foreign_keys = ON')
        self.db.executescript(MIGRATION.read_text(encoding='utf-8'))

    def row(self, table, **fields):
        columns = ','.join(fields)
        placeholders = ','.join('?' for _ in fields)
        self.db.execute(f'INSERT INTO {table} ({columns}) VALUES ({placeholders})', tuple(fields.values()))

    def scalar(self, sql, args=()):
        return self.db.execute(sql, args).fetchone()[0]

    def reject(self, table, **fields):
        with self.assertRaises(sqlite3.IntegrityError):
            self.row(table, **fields)

    def fixtures(self):
        for group in ('g1', 'g2', 'g3'):
            self.row('groups', id=group, name=group, date=DATE)
        self.row('media', id='m1', object_key='test/image.jpg', content_type='image/jpeg')
        self.row('markers', id='p1', group_id='g1', name='spot', kind='fish', color='#7960b7', lat=31.5, lon=120.2, thumbnail_media_id='m1')
        self.row('equipment_owners', id='o1', name='owner')
        self.row('equipment', id='e1', title='rod', equipment_type='rod', owner_id='o1')
        self.row('equipment_events', id='ev1', equipment_id='e1', event_type='purchased', occurred_at=DATE, status_after='active')
        self.row('species', id='s1', name='fish')
        self.row('techniques', id='t1', name='retrieve')
        self.row('group_equipment', id='ge1', group_id='g1', equipment_id='e1', name='rod')
        self.row('group_techniques', id='gt1', group_id='g1', technique_id='t1', name='retrieve')
        self.row('loadouts', id='l1', title='combo')
        self.row('loadout_versions', id='v1', loadout_id='l1', version_number=1, title_snapshot='combo', created_at=DATE)
        self.row('loadout_version_items', version_id='v1', slot='rod', equipment_id='e1', snapshot=json.dumps({'id': 'e1', 'title': 'rod'}))
        snap = json.dumps({'id': 'p1', 'group_id': 'g1', 'name': 'spot', 'kind': 'fish', 'color': '#7960b7', 'lat': 31.5, 'lon': 120.2})
        self.db.execute('UPDATE groups SET location_snapshots = ?, loadout_version_id = ? WHERE id = ?', (f'[{snap}]', 'v1', 'g1'))
        self.row('catches', id='c1', group_id='g1', name='fish', species_id='s1', spot_id='p1', spot_snapshot=snap, loadout_version_id='v1')
        return snap

    def test_empty_schema_and_fields(self):
        expected = {
            'media': 'id object_key filename content_type width height time lat lon',
            'equipment_owners': 'id name',
            'equipment': 'id title equipment_type owner_id brand model parameters custom_parameters purchased_at price_minor currency purchase_url notes status removed_at',
            'equipment_events': 'id equipment_id event_type occurred_at notes status_after',
            'loadouts': 'id title notes',
            'loadout_versions': 'id loadout_id version_number title_snapshot notes_snapshot created_at',
            'loadout_version_items': 'version_id slot equipment_id snapshot',
            'groups': 'id name date notes location_snapshots loadout_version_id',
            'markers': 'id group_id name kind color lat lon thumbnail_media_id removed_at',
            'group_location_links': 'group_id marker_id',
            'species': 'id name',
            'techniques': 'id name',
            'catches': 'id group_id name species_id length_cm weight_g spot_id spot_snapshot note loadout_version_id',
            'group_equipment': 'id group_id equipment_id name note',
            'group_techniques': 'id group_id technique_id name note',
            'media_links': 'id media_id group_id catch_id equipment_id group_equipment_id group_technique_id version_id slot marker_id role caption position',
        }
        tables = {r[0] for r in self.db.execute("SELECT name FROM sqlite_schema WHERE type='table'")}
        self.assertEqual(tables, set(expected))
        for table, columns in expected.items():
            self.assertEqual([r[1] for r in self.db.execute(f'PRAGMA table_info({table})')], columns.split())
            self.assertEqual(self.scalar(f'SELECT count(*) FROM {table}'), 0)
        self.assertEqual(self.scalar('PRAGMA integrity_check'), 'ok')
        self.assertEqual(self.db.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_valid_records_and_fk(self):
        self.fixtures()
        self.reject('catches', id='bad', group_id='missing', name='fish')
        self.reject('equipment', id='bad', title='rod', equipment_type='rod', owner_id='missing')
        self.reject('group_techniques', id='bad', group_id='g1', technique_id='missing', name='retrieve')
        self.assertEqual(self.db.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_ranges_and_enums(self):
        self.fixtures()
        self.reject('markers', id='bad', group_id='g1', name='spot', kind='fish', color='#7960b7', lat=91, lon=0)
        self.reject('markers', id='bad', group_id='g1', name='spot', kind='unknown', color='#7960b7', lat=0, lon=0)
        self.reject('equipment', id='bad', title='rod', equipment_type='unknown')
        self.reject('equipment', id='bad', title='rod', equipment_type='rod', price_minor=-1)
        self.reject('equipment', id='bad', title='rod', equipment_type='rod', parameters='[]')
        self.reject('equipment_events', id='bad', equipment_id='e1', event_type='lost', occurred_at=DATE, status_after='active')
        self.reject('catches', id='bad', group_id='g1', name='fish', weight_g=-1)
        self.reject('catches', id='bad', group_id='g1', name='fish', spot_id='p1')

    def test_unique_relations(self):
        self.fixtures()
        self.row('group_location_links', group_id='g2', marker_id='p1')
        self.reject('group_location_links', group_id='g2', marker_id='p1')
        self.reject('group_location_links', group_id='g1', marker_id='p1')
        self.reject('group_equipment', id='bad', group_id='g1', equipment_id='e1', name='rod')
        self.reject('species', id='bad', name='fish')
        self.reject('loadout_versions', id='bad', loadout_id='l1', version_number=1, title_snapshot='combo', created_at=DATE)
        self.reject('loadout_version_items', version_id='v1', slot='rod', equipment_id='e1', snapshot='{}')

    def test_marker_move_and_soft_delete(self):
        snap = self.fixtures()
        self.row('group_location_links', group_id='g2', marker_id='p1')
        self.row('group_location_links', group_id='g3', marker_id='p1')
        self.db.execute("UPDATE markers SET group_id='g2', kind='parking' WHERE id='p1'")
        self.assertEqual(self.scalar("SELECT count(*) FROM group_location_links WHERE group_id='g2'"), 0)
        self.assertEqual(self.scalar("SELECT count(*) FROM group_location_links WHERE group_id='g3'"), 1)
        self.db.execute("UPDATE markers SET removed_at=? WHERE id='p1'", (DATE,))
        self.assertEqual(self.scalar('SELECT count(*) FROM group_location_links'), 0)
        self.reject('group_location_links', group_id='g3', marker_id='p1')
        self.assertEqual(self.scalar("SELECT spot_snapshot FROM catches WHERE id='c1'"), snap)
        self.assertEqual(self.scalar("SELECT location_snapshots FROM groups WHERE id='g1'"), f'[{snap}]')
        for sql in ("DELETE FROM markers WHERE id='p1'", "DELETE FROM groups WHERE id='g1'"):
            with self.assertRaises(sqlite3.IntegrityError):
                self.db.execute(sql)
        self.assertEqual(self.scalar('SELECT count(*) FROM catches'), 1)

    def test_equipment_history_and_version_restrict(self):
        self.fixtures()
        self.db.execute("UPDATE equipment SET title='changed', removed_at=? WHERE id='e1'", (DATE,))
        self.assertEqual(self.scalar("SELECT name FROM group_equipment WHERE id='ge1'"), 'rod')
        self.assertEqual(self.scalar("SELECT json_extract(snapshot,'$.title') FROM loadout_version_items WHERE version_id='v1'"), 'rod')
        for sql in ("DELETE FROM equipment WHERE id='e1'", "DELETE FROM loadouts WHERE id='l1'"):
            with self.assertRaises(sqlite3.IntegrityError):
                self.db.execute(sql)
        self.assertEqual(self.scalar('SELECT count(*) FROM equipment_events'), 1)
        self.assertEqual(self.scalar("SELECT loadout_version_id FROM catches WHERE id='c1'"), 'v1')

    def test_media_ownership_and_cleanup(self):
        self.fixtures()
        self.row('media_links', id='ml1', media_id='m1', group_id='g1', marker_id='p1', position=0)
        self.row('media_links', id='ml2', media_id='m1', equipment_id='e1', role='main', position=0)
        self.row('media_links', id='ml3', media_id='m1', version_id='v1', slot='rod', role='main', position=0)
        self.row('media_links', id='ml4', media_id='m1', catch_id='c1', position=0)
        self.reject('media_links', id='bad', media_id='m1', position=0)
        self.reject('media_links', id='bad', media_id='m1', group_id='g1', catch_id='c1', position=0)
        self.reject('media_links', id='bad', media_id='m1', equipment_id='e1', role='main', position=1)
        self.reject('media_links', id='bad', media_id='m1', version_id='v1', slot='reel', role='main', position=0)
        self.db.execute("DELETE FROM media_links WHERE id='ml1'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("DELETE FROM media WHERE id='m1'")
        self.db.execute("DELETE FROM catches WHERE id='c1'")
        self.assertEqual(self.scalar("SELECT count(*) FROM media_links WHERE id='ml4'"), 0)
        self.assertEqual(self.scalar('SELECT count(*) FROM media_links'), 2)
        self.assertEqual(self.scalar('SELECT count(*) FROM species'), 1)
        self.assertEqual(self.scalar('SELECT count(*) FROM media'), 1)
        self.assertEqual(self.db.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_photo_only_intermediate_state(self):
        # The service validates name-or-photo after all writes in one transaction.
        self.fixtures()
        self.row('catches', id='photo', group_id='g1')
        self.row('media_links', id='photo-link', media_id='m1', catch_id='photo', position=0)
        self.assertEqual(self.scalar("SELECT count(*) FROM media_links WHERE catch_id='photo'"), 1)


if __name__ == '__main__':
    unittest.main()
