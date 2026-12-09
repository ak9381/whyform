import json, unittest
from whyform.builder import fetch


class FdaExcerpt(unittest.TestCase):
    def test_fda_free_text_never_reaches_the_excerpt(self):
        doc = {'meta': {'results': {'total': 1}}, 'results': [{
            'recall_number': 'F-0001-2026', 'classification': 'Class I', 'report_date': '20260101',
            'recalling_firm': 'Acme Snacks', 'address_1': '1 Main St', 'reason_for_recall': 'Undeclared milk in Acme Bar',
            'product_description': 'Acme Bar 50 g, lot 123', 'openfda': {'brand': ['Acme']}}]}
        e = fetch._excerpt('https://api.fda.gov/food/enforcement.json', json.dumps(doc).encode())
        for word in ('Acme', 'Main St', 'Undeclared', 'lot 123'):
            self.assertNotIn(word, e)
        self.assertIn('F-0001-2026', e)
        self.assertIn('"reason_for_recall": "<text>"', e)

    def test_other_hosts_keep_the_plain_excerpt(self):
        self.assertEqual(fetch._excerpt('https://schema.org/Offer', b'x' * 3000), 'x' * fetch.EXCERPT)

    def test_unparseable_fda_text_keeps_nothing(self):
        self.assertEqual(fetch._excerpt('https://api.fda.gov/food/enforcement.json', b'Acme <html>'), '')


class FdaFinalHost(unittest.TestCase):
    RECORD = json.dumps({'results': [{'recall_number': 'F-1', 'recalling_firm': 'Acme Snacks'}]}).encode()

    def test_redirect_to_api_fda_gov_is_scrubbed_by_the_final_host(self):
        from unittest import mock
        from whyform.builder import runs
        with mock.patch.object(fetch, '_live', return_value=(200, self.RECORD, False, 'https://api.fda.gov/food/x.json')), \
                mock.patch.object(runs, 'write_json'), mock.patch.object(runs, 'next_file'), \
                mock.patch.object(fetch.client, 'is_dry', return_value=False):
            rec = fetch.get('r1', 'https://www.fda.gov/go')
        self.assertNotIn('Acme', rec['text'])
        self.assertIn('"recalling_firm": "<text>"', rec['text'])
        self.assertEqual(rec['url'], 'https://www.fda.gov/go')

    def test_fda_pages_other_than_the_api_docs_keep_nothing(self):
        for u in ('https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/acme',
                  'https://fda.gov/x/Enforcement-Reports', 'https://www.accessdata.fda.gov/RECALL/x',
                  'https://www.accessdata.fda.gov/scripts/ires/index.cfm?Product=1',
                  'https://www.fda.gov/media/12345/download', 'https://www.fda.gov/food/labeling'):
            self.assertEqual(fetch._excerpt(u, b'Acme Snacks recalls bars'), '', u)

    def test_open_fda_docs_keep_the_plain_excerpt(self):
        self.assertEqual(fetch._excerpt('https://open.fda.gov/apis/food/', b'docs ' * 10), 'docs ' * 10)
        self.assertEqual(fetch._excerpt('https://open.fda.gov/apis/', b'x' * 3000), 'x' * fetch.EXCERPT)
