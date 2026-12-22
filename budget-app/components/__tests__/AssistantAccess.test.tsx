import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import AssistantAccessScreen, { timeAgo } from '../../app/settings/assistant-access';
import * as api from '../../utils/api';

// All names, ids and amounts here are made up.

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-router', () => ({
  useFocusEffect: (run: () => void) => jest.requireActual('react').useEffect(run, [run]),
}));
jest.mock('@/components/GradientBackground', () => ({
  __esModule: true,
  default: ({ children }: any) => children,
}));
jest.mock('@/components/BackButton', () => ({ BackButton: () => null }));
jest.mock('@/components/Skeleton', () => ({ Skeleton: () => null, SkeletonStack: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
}));
jest.mock('../../utils/api', () => ({
  fetchAssistantTokens: jest.fn(),
  createAssistantToken: jest.fn(),
  revokeAssistantToken: jest.fn(),
  fetchAssistantProposals: jest.fn(),
  resolveAssistantProposal: jest.fn(),
  fetchAssistantChanges: jest.fn(),
}));

const mocked = api as jest.Mocked<typeof api>;
const now = new Date().toISOString();

function seed() {
  mocked.fetchAssistantTokens.mockResolvedValue({
    tokens: [
      { id: 't1', label: 'Hermes', scope: 'write', created_at: now, last_used_at: now, revoked_at: null },
      { id: 't2', label: 'Dashboard', scope: 'read', created_at: now, last_used_at: null, revoked_at: null },
      { id: 't3', label: 'Old one', scope: 'read', created_at: now, last_used_at: null, revoked_at: now },
    ],
  });
  mocked.fetchAssistantProposals.mockResolvedValue({
    proposals: [
      { id: 'p1', tool: 'set_budget_amount', summary: 'Change the monthly budget "Groceries" from $500.00 to $450.00', status: 'pending', token_label: 'Hermes', created_at: now },
    ],
  });
  mocked.fetchAssistantChanges.mockResolvedValue({
    changes: [
      { id: 'c1', token_label: 'Hermes', tool: 'create_goal', summary: 'Create savings goal "Holiday fund" with a $900 target', outcome: 'applied', created_at: now },
      { id: 'c2', token_label: 'Hermes', tool: 'create_budget', summary: 'Create expense budget "Dining out" at $250/monthly', outcome: 'declined', created_at: now },
    ],
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  seed();
});

describe('AssistantAccessScreen', () => {
  it('shows what is waiting, who is connected and what was changed', async () => {
    render(<AssistantAccessScreen />);
    expect(await screen.findByText('Change the monthly budget "Groceries" from $500.00 to $450.00')).toBeTruthy();
    expect(screen.getByText('Waiting for your OK')).toBeTruthy();
    expect(screen.getByText('Can make changes')).toBeTruthy();
    expect(screen.getByText('Read only')).toBeTruthy();
    expect(screen.getByText('Dashboard')).toBeTruthy();
    expect(screen.queryByText('Old one')).toBeNull(); // revoked tokens are not listed
    expect(screen.getByText('Done')).toBeTruthy();
    expect(screen.getByText('Declined')).toBeTruthy();
  });

  it('approves and declines a proposal through the approval endpoints', async () => {
    mocked.resolveAssistantProposal.mockResolvedValue({} as any);
    render(<AssistantAccessScreen />);
    fireEvent.press(await screen.findByText('Approve'));
    await waitFor(() => expect(mocked.resolveAssistantProposal).toHaveBeenCalledWith('p1', true));
    fireEvent.press(await screen.findByText('Decline'));
    await waitFor(() => expect(mocked.resolveAssistantProposal).toHaveBeenCalledWith('p1', false));
  });

  it('creates a read-only token unless changes are asked for, and shows the value once', async () => {
    mocked.createAssistantToken.mockResolvedValue({
      id: 't9', label: 'Hermes two', scope: 'read', created_at: now, last_used_at: null, revoked_at: null,
      token: 'cfro_made-up-value-for-a-test',
    });
    render(<AssistantAccessScreen />);
    fireEvent.press(await screen.findByText('New access token'));
    fireEvent.changeText(screen.getByLabelText('Token name'), '  Hermes two ');
    fireEvent.press(screen.getByText('Create token'));
    await waitFor(() => expect(mocked.createAssistantToken).toHaveBeenCalledWith('Hermes two', 'read'));
    expect(await screen.findByText('cfro_made-up-value-for-a-test')).toBeTruthy();
    fireEvent.press(screen.getByText("I've saved it"));
    expect(screen.queryByText('cfro_made-up-value-for-a-test')).toBeNull();
  });

  it('asks for the write scope only when that option is picked', async () => {
    mocked.createAssistantToken.mockResolvedValue({
      id: 't9', label: 'Hermes', scope: 'write', created_at: now, last_used_at: null, revoked_at: null,
      token: 'cfrw_made-up-value-for-a-test',
    });
    render(<AssistantAccessScreen />);
    fireEvent.press(await screen.findByText('New access token'));
    fireEvent.changeText(screen.getByLabelText('Token name'), 'Hermes');
    fireEvent.press(screen.getAllByText('Can make changes').pop()!);
    fireEvent.press(screen.getByText('Create token'));
    await waitFor(() => expect(mocked.createAssistantToken).toHaveBeenCalledWith('Hermes', 'write'));
  });

  it('says so when loading fails', async () => {
    mocked.fetchAssistantTokens.mockRejectedValue(new Error('offline'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    render(<AssistantAccessScreen />);
    expect(await screen.findByText("Couldn't load assistant access")).toBeTruthy();
  });
});

describe('timeAgo', () => {
  const at = new Date('2026-12-22T12:00:00Z');
  it('reads as a person would say it', () => {
    expect(timeAgo(null, at)).toBe('never');
    expect(timeAgo('2026-12-22T11:59:40Z', at)).toBe('just now');
    expect(timeAgo('2026-12-22T11:58:00Z', at)).toBe('2 min ago');
    expect(timeAgo('2026-12-22T09:00:00Z', at)).toBe('3 h ago');
    expect(timeAgo('2026-12-21T10:00:00Z', at)).toBe('yesterday');
    expect(timeAgo('2026-12-19T10:00:00Z', at)).toBe('3 days ago');
  });
});
