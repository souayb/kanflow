import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import GithubIntegrationModal from './GithubIntegrationModal';
import { api } from '../lib/api';

vi.mock('../lib/api', () => ({
  api: {
    githubRepositories: vi.fn(),
    configureGithub: vi.fn(),
    startGithubAuth: vi.fn(),
    startGithubCli: vi.fn(),
  },
}));

const props = {
  status: { connected: false, appAvailable: true },
  result: null,
  onChanged: vi.fn(),
  onClose: vi.fn(),
};

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.resetAllMocks();
});

it('starts sign-in before requesting any repository details', async () => {
  vi.mocked(api.startGithubAuth).mockRejectedValue(new Error('offline'));
  render(<GithubIntegrationModal {...props}/>);
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with GitHub' }));
  expect(api.startGithubAuth).toHaveBeenCalledWith();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not start sign-in');
});

it('keeps the existing connection untouched until a repository is confirmed', async () => {
  sessionStorage.setItem('kanflow:github-selection', 'fixture-id');
  vi.mocked(api.githubRepositories).mockResolvedValue({
    repositories: [{ owner: 'team', repo: 'board', ownerIsOrg: true, private: true }], more: false,
  });
  render(<GithubIntegrationModal {...props} result="choose"/>);
  const repository = await screen.findByRole('radio', { name: 'team/board · Private' });
  expect(sessionStorage.getItem('kanflow:github-selection')).toBeNull();
  expect(api.configureGithub).not.toHaveBeenCalled();
  fireEvent.click(repository);
  fireEvent.click(screen.getByRole('button', { name: 'Connect repository' }));
  await waitFor(() => expect(props.onClose).toHaveBeenCalled());
  expect(api.configureGithub).toHaveBeenCalledWith({
    owner: 'team', repo: 'board', ownerIsOrg: true, selectionId: 'fixture-id', projectNumber: undefined,
  });
});

it('supports personal tokens when OAuth is unavailable', async () => {
  render(<GithubIntegrationModal {...props} status={{ connected: false, appAvailable: false, setupAvailable: true }}/>);
  expect(screen.getByRole('button', { name: 'Set up GitHub sign-in' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Use a personal access token' }));
  const token = screen.getByPlaceholderText('github_pat_…');
  expect(token).toHaveAttribute('type', 'password');
  fireEvent.change(token, { target: { value: 'fixture' } });
  fireEvent.change(screen.getByLabelText('Owner'), { target: { value: 'team' } });
  fireEvent.change(screen.getByLabelText('Repository'), { target: { value: 'board' } });
  fireEvent.click(screen.getByRole('button', { name: 'Connect repository' }));
  await waitFor(() => expect(api.configureGithub).toHaveBeenCalledWith(expect.objectContaining({ token: 'fixture' })));
});

it('shows canceled authorization and never submits a repository', () => {
  render(<GithubIntegrationModal {...props} result="denied"/>);
  expect(screen.getByRole('alert')).toHaveTextContent('canceled');
  expect(api.configureGithub).not.toHaveBeenCalled();
});

it('uses the existing CLI login and searches paginated repositories before connecting', async () => {
  vi.mocked(api.startGithubCli).mockResolvedValue({ selectionId: 'selection', login: 'octocat' });
  vi.mocked(api.githubRepositories)
    .mockResolvedValueOnce({ repositories: [{ owner: 'team', repo: 'one', private: true, ownerIsOrg: true }], more: true })
    .mockResolvedValueOnce({ repositories: [{ owner: 'octocat', repo: 'two', private: false, ownerIsOrg: false }], more: false });
  render(<GithubIntegrationModal {...props} status={{ connected: true, cliAvailable: true, configured: true }}/>);
  fireEvent.click(screen.getByRole('button', { name: 'Continue with GitHub CLI' }));
  const two = await screen.findByRole('radio', { name: 'octocat/two' });
  expect(screen.getByText('@octocat')).toBeInTheDocument();
  expect(api.startGithubAuth).not.toHaveBeenCalled();
  expect(api.configureGithub).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Search repositories'), { target: { value: 'TWO' } });
  expect(screen.getAllByRole('radio')).toHaveLength(1);
  fireEvent.click(two);
  expect(api.configureGithub).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Connect repository' }));
  await waitFor(() => expect(props.onClose).toHaveBeenCalled());
  expect(api.configureGithub).toHaveBeenCalledWith({
    owner: 'octocat', repo: 'two', ownerIsOrg: false, selectionId: 'selection', projectNumber: undefined,
  });
});

it('offers a retry if the CLI has signed out', async () => {
  vi.mocked(api.startGithubCli).mockRejectedValue(new Error('cli_login_required'));
  render(<GithubIntegrationModal {...props} status={{ connected: false, cliAvailable: true }}/>);
  const button = screen.getByRole('button', { name: 'Continue with GitHub CLI' });
  fireEvent.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent('gh auth login');
  expect(button).toBeEnabled();
  expect(api.configureGithub).not.toHaveBeenCalled();
});
