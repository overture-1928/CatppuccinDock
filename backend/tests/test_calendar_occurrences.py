import unittest
import test_auth
from test_auth import HEADERS


class OccurrenceTests(unittest.TestCase):
    setUp = test_auth.AuthenticationTests.setUp
    tearDown = test_auth.AuthenticationTests.tearDown
    setup_owner = test_auth.AuthenticationTests.setup_owner
    path = '/api/workspace/calendar'

    def submit(self, event, revision=''):
        return self.client.put(self.path, headers=HEADERS, json={'revision': revision, 'records': [event]})

    def test_monthly_exceptions_round_trip_with_stale_write_protection(self):
        self.setup_owner()
        series = dict(id='s', title='회계 마감', day='2028-01-31', repeat='매월', time='11:00', minutes=45, place='')
        before = self.submit(series).json()
        self.assertEqual(before['records'], [series])
        change = dict(title='이른 마감', place='강의실', time='08:00', minutes=30)
        edited = dict(series, exceptions={'2028-02-29': None, '2028-03-31': change})
        response = self.submit(edited, before['revision'])
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()['records'], [edited])
        self.assertEqual(self.submit(series, before['revision']).status_code, 409)
        self.assertEqual(self.client.get(self.path).json()['records'], [edited])
        restored = self.submit(dict(series, exceptions={}), response.json()['revision'])
        self.assertEqual(restored.json()['records'], [series])

    def test_allow_only_valid_occurrences_and_values(self):
        self.setup_owner()
        series = dict(id='w', title='주간', day='2032-04-01', repeat='매주', time='11:00', minutes=45, place='')
        for rules in [
            {'exceptions': {'2032-03-25': None}},
            {'exceptions': {'2032-04-09': None}},
            {'repeat': '한 번', 'exceptions': {'2032-04-01': None}},
            {'repeat': '매월', 'exceptions': {'2032-04-08': None}},
            {'exceptions': {'2032-04-08': {'title': '다른 날', 'minutes': 1, 'time': '25:60'}}},
            {'exceptions': {'2032-04-08': {'title': '반복', 'repeat': '매주', 'minutes': 2, 'time': '12:00'}}},
        ]:
            self.assertEqual(self.submit(series | rules).status_code, 422)
        self.assertEqual(self.client.get(self.path).json()['records'], [])
        self.assertEqual(self.submit(dict(series, exceptions={'2032-04-08': None})).status_code, 200)
