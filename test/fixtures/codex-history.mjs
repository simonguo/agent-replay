export function codexHistory(workspace, worktree = workspace, outside = '/other-project') {
  const start = 1760000000;
  const threads = [workspace, worktree, outside].map((cwd, index) => ({
    id: '01996a00-54a0-7b0f-b30a-562f1c095d7' + index, name: 'Verify checkout',
    source: 'vscode', cwd, createdAt: start - 3600, updatedAt: start - index,
  }));
  const run = (id, cwd, exitCode, aggregatedOutput, command = "/bin/zsh -lc 'export TMPDIR=/tmp\nnode --test checkout.test.mjs'") => ({
    id, type: 'commandExecution', cwd, exitCode, aggregatedOutput, command, status: exitCode === 0 ? 'completed' : 'failed',
  });
  const change = (id, diff) => ({
    id, type: 'fileChange', status: 'completed', changes: [{ path: workspace + '/checkout.js', kind: { type: 'update' }, diff }],
  });
  const patch = '@@ -1 +1 @@\n-price = 98\n+price = 97.2\n';
  const turns = [
    { id: 'work', status: 'completed', startedAt: start - 20, completedAt: start, items: [
      run('baseline', workspace, 0, 'Tests  1 passed'),
      run('failure', workspace, 1, [
        'not ok 1 - discounted total',
        "  failureType: 'testCodeFailure'",
        '  error: |-',
        '    Expected values to be strictly equal:',
        '    98 !== 97.2',
        "  code: 'ERR_ASSERTION'",
        "  name: 'AssertionError'",
        '  expected: 97.2',
        '  actual: 98',
        '# pass 0',
        '# fail 1',
      ].join('\n')),
      run('other-dir', workspace + '/other-dir', 0, 'Tests  1 passed'),
      change('change', patch),
      change('revision', '@@ -2 +2 @@\n-round = false\n+round = true\n'),
      run('pass', workspace, 0, 'Tests  2 passed'),
    ] },
    { id: 'recap', status: 'inProgress', startedAt: start, items: [
      { id: 'recap-prompt', type: 'userMessage', content: [{ type: 'text', text: 'Review this task' }] },
    ] },
  ];
  const calls = [];
  const hooks = ['userPromptSubmit', 'stop', 'interrupt'].map((eventName) => ({
    pluginId: 'agent-replay@agent-replay-local', eventName, enabled: true, trustStatus: 'untrusted',
  }));
  return {
    threadId: threads[0].id, otherId: threads[1].id, outsideId: threads[2].id, patch, calls, turns, hooks,
    connect: async (cwd, read) => read(async (method, args) => {
      calls.push(method);
      if (method === 'hooks/list') return { data: [{ hooks }] };
      if (method === 'thread/list') return { data: threads };
      if (method === 'thread/read') return { thread: threads.find((thread) => thread.id === args.threadId) };
      if (method === 'thread/turns/list') return {
        data: args.threadId === threads[0].id ? [...turns].reverse() : [{ id: 'other', status: 'interrupted', items: [
          run('search', worktree, 0, 'npm test -- checkout', 'rg "npm test -- checkout" README.md'),
        ] }],
      };
      throw Error('Unexpected call: ' + method);
    }),
  };
}
