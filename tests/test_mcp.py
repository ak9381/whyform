import json, os, subprocess, sys, unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')


class McpOverStdio(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        env = dict(os.environ, WHYFORM_RL=os.path.join(ROOT, 'whyform.rl'))
        env.pop('WHYFORM_WRITE', None)  # always work on a copy in tests
        cls.p = subprocess.Popen([sys.executable, '-m', 'whyform.mcp'], cwd=ROOT, env=env, text=True,
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        cls.n = 0

    @classmethod
    def tearDownClass(cls):
        cls.p.stdin.close()
        cls.p.wait(timeout=10)
        cls.p.stdout.close()

    def send(self, method, params=None, notify=False):
        msg = {'jsonrpc': '2.0', 'method': method, 'params': params or {}}
        if not notify:
            McpOverStdio.n += 1
            msg['id'] = self.n
        self.p.stdin.write(json.dumps(msg) + '\n')
        self.p.stdin.flush()
        if not notify:
            out = json.loads(self.p.stdout.readline())
            self.assertEqual(out['id'], self.n)
            return out

    def call(self, name, **args):
        res = self.send('tools/call', {'name': name, 'arguments': args})['result']
        return res, (None if res['isError'] else json.loads(res['content'][0]['text']))

    def test_1_handshake_and_tools(self):
        init = self.send('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 't'}})
        self.assertEqual(init['result']['protocolVersion'], '2025-06-18')
        self.assertIn('tools', init['result']['capabilities'])
        self.send('notifications/initialized', notify=True)
        self.assertEqual(self.send('ping')['result'], {})
        tools = self.send('tools/list')['result']['tools']
        self.assertEqual(sorted(t['name'] for t in tools),
                         ['approve_line', 'change_recipe', 'cypher', 'edit_fact', 'grow', 'plan_page', 'set_taste', 'why'])
        self.assertEqual(self.send('nope')['error']['code'], -32601)

    def test_2_edit_recipe_then_why(self):
        _, res = self.call('change_recipe', product='daybreak-bar', action='swap', ingredient='en:coconut-oil', **{'with': 'en:ghee'})
        changed = {l['claim']: l for l in res['lines']}
        self.assertEqual(changed['faq.allergens']['after'], 'Contains: milk, nuts.')
        _, why = self.call('why', product='daybreak-bar', claim='faq.allergens')
        self.assertEqual(why['path'], ['recipe', 'en:ghee', 'en:butterfat', 'en:milkfat', 'en:dairy', 'faq.allergens'])
        res, _ = self.call('change_recipe', product='daybreak-bar', action='swap', ingredient='en:pea-protein',
                           **{'with': 'en:whey-protein-isolate'})  # pea protein is in daybreak-bar-us: the error names the recipe
        self.assertTrue(res['isError'])
        self.assertRegex(res['content'][0]['text'], r"'en:pea-protein' is not in daybreak-bar\. Its ingredients: en:\S+, .*en:sea-salt")

    def test_3_edit_fact(self):
        _, res = self.call('edit_fact', product='daybreak-bar', fact='mrp', value=449)
        self.assertEqual({l['claim']: l for l in res['lines']}['hero.price']['after'], '₹359 (MRP ₹449)')
        out = self.send('tools/call', {'name': 'edit_fact', 'arguments': {'product': 'daybreak-bar', 'fact': 'savings', 'value': 1}})
        self.assertEqual(out['error']['code'], -32602)  # a derived fact is outside the schema's enum

    def test_4_cypher_reads_but_refuses_writes(self):
        _, rows = self.call('cypher', query="MATCH (:Ingredient {id: $i})-[:IS_A]->(p) RETURN p.id AS id", params={'i': 'en:ghee'})
        self.assertEqual(rows, [{'id': 'en:butterfat'}])
        for q in ("MATCH (n) DETACH DELETE n", "create (:X)", "MATCH (f:Fact) set f.value = '1'"):
            res, _ = self.call('cypher', query=q)
            self.assertTrue(res['isError'], q)


if __name__ == '__main__':
    unittest.main()
