import {
  allowance,
  allowanceLine,
  approvedNote,
  conversationTitle,
  failureReason,
  periodWords,
  placeName,
  readStream,
  seeRows,
  starterPrompts,
} from '../advisorModel';

describe('readStream', () => {
  it('reads complete lines and keeps a half line for later', () => {
    const first = readStream('data: {"type":"text","text":"Yes, "}\n\ndata: {"type":"te');
    expect(first.events).toEqual([{ type: 'text', text: 'Yes, ' }]);
    expect(first.rest).toBe('data: {"type":"te');

    const second = readStream(first.rest + 'xt","text":"with a change."}\n');
    expect(second.events).toEqual([{ type: 'text', text: 'with a change.' }]);
    expect(second.rest).toBe('');
  });

  it('reads a queued action and an error, and skips what is not JSON', () => {
    const { events } = readStream(
      [
        'event: message',
        'data: {"type":"pending_action","action_id":"a1","tool_name":"update_goal","summary":"Raise the trip fund to $350 a month"}',
        'data: [DONE]',
        'data: {"type":"error","error":"model busy"}',
        '',
      ].join('\n'),
    );
    expect(events).toEqual([
      { type: 'pending_action', action_id: 'a1', tool_name: 'update_goal', summary: 'Raise the trip fund to $350 a month' },
      { type: 'error', error: 'model busy' },
    ]);
  });

  it('waits when no line has finished', () => {
    expect(readStream('data: {"type"')).toEqual({ events: [], rest: 'data: {"type"' });
  });
});

describe('seeRows', () => {
  it('names each bank with its state, broken ones first', () => {
    const rows = seeRows([
      { id: '1', institution_name: 'Harbor Bank', item_status: 'good' },
      { id: '2', institution_name: 'Northway Loans', item_status: 'error' },
      { id: '3', institution_name: '', item_status: 'revoked' },
      { id: '4', institution_name: 'Maple Credit', item_status: 'something_new' },
    ]);
    expect(rows.map((r) => [r.name, r.state, r.tone, r.broken])).toEqual([
      ['Northway Loans', 'Out of date', 'warn', true],
      ['Linked bank', 'Disconnected', 'warn', true],
      ['Harbor Bank', 'Connected', 'pos', false],
      ['Maple Credit', 'Not checked', 'neutral', false],
    ]);
  });

  it('is empty for no banks or a bad answer', () => {
    expect(seeRows(null)).toEqual([]);
    expect(seeRows({} as any)).toEqual([]);
  });
});

describe('allowance', () => {
  it('uses the numbers the API gives', () => {
    const a = allowance({ limit: 10, used: 7, remaining: 3, window_days: 7 });
    expect(a).toEqual({ limit: 10, used: 7, remaining: 3, pct: 70, period: 'week' });
    expect(allowanceLine(a!)).toBe('3 of 10 questions left.');
  });

  it('works out what is missing and never goes below zero', () => {
    expect(allowance({ limit: 10, used: 12 })).toMatchObject({ used: 10, remaining: 0, pct: 100 });
    expect(allowance({ limit: 10, remaining: 4 })).toMatchObject({ used: 6, remaining: 4 });
  });

  it('is null without a limit', () => {
    expect(allowance(null)).toBeNull();
    expect(allowance({ used: 2 })).toBeNull();
    expect(allowance({ limit: 0, used: 0 })).toBeNull();
  });

  it('names the period', () => {
    expect(periodWords(7)).toBe('week');
    expect(periodWords(30)).toBe('month');
    expect(periodWords(14)).toBe('14 days');
    expect(periodWords(undefined)).toBe('period');
  });
});

describe('copy', () => {
  it('drops the phone directions from where a change shows', () => {
    expect(placeName('Savings (Home menu → Savings)')).toBe('Savings');
    expect(placeName('Budget tab')).toBe('Budget');
    expect(placeName('Settings → Categories')).toBe('Settings, Categories');
    expect(approvedNote('Budget tab')).toBe('Done. You can see it in Budget.');
    expect(approvedNote(undefined)).toBe('Done. The change is made.');
  });

  it('gives a failure reason only when it is a plain sentence', () => {
    expect(failureReason('{"status":"failed","error":"goal not found"}')).toBe('goal not found');
    expect(failureReason('Action not found or already resolved')).toBe('Action not found or already resolved');
    expect(failureReason('<html><body>502</body></html>')).toBe('');
    expect(failureReason('{broken')).toBe('');
    expect(failureReason(undefined)).toBe('');
  });

  it('titles a conversation', () => {
    expect(conversationTitle('Can we afford the trip?')).toBe('Can we afford the trip?');
    expect(conversationTitle('New Conversation')).toBe('New conversation');
    expect(conversationTitle('  ')).toBe('New conversation');
  });

  it('offers prompts in the right voice', () => {
    expect(starterPrompts(true)[0]).toBe('Where did we overspend this month?');
    expect(starterPrompts(false)[0]).toBe('Where did I overspend this month?');
  });
});
