import { act, renderHook, waitFor, render, screen } from '@testing-library/react-native';
import { useAssignmentPhoto } from '@/features/photos/use-assignment-photo';
import { PhotoCopy, practicePlaceholder } from '@/features/photos/photo-copy';
import { photoFixture, makeSubmission, preparedPhoto } from './photo-fixtures';

async function setup() {
  const fixture = photoFixture();
  const hook = await renderHook(() => useAssignmentPhoto(fixture.gateway, fixture.drafts));
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  await act(() => hook.result.current.acceptPhoto(preparedPhoto));
  return { ...fixture, ...hook };
}
it('persists optional text before upload and retains it after an upload failure and retry', async () => {
  const { result, gateway } = await setup();
  gateway.upload.mockRejectedValueOnce(new Error('offline'));
  await act(() => {
    result.current.updateCopy('title', ' Une promenade ');
    result.current.updateCopy('description', 'Je me promène.');
  });
  await act(() => result.current.submit());
  expect(gateway.saveCopy).toHaveBeenCalledWith(expect.any(String), 0, {
    title: 'Une promenade',
    description: 'Je me promène.',
  });
  expect(gateway.saveCopy.mock.invocationCallOrder[0]).toBeLessThan(
    gateway.upload.mock.invocationCallOrder[0],
  );
  expect(gateway.finalize).not.toHaveBeenCalled();
  expect(result.current.copy.description).toBe('Je me promène.');
  await act(() => result.current.submit());
  expect(gateway.saveCopy).toHaveBeenCalledTimes(1);
  expect(result.current.data?.submission?.photo_title).toBe('Une promenade');
  expect(result.current.data?.submission?.photo_description).toBe('Je me promène.');
  expect(result.current.data?.submission?.status).toBe('completed');
});
it('permits photo-only submission without a metadata write', async () => {
  const { result, gateway } = await setup();
  await act(() => result.current.submit());
  expect(gateway.saveCopy).not.toHaveBeenCalled();
  expect(gateway.finalize).toHaveBeenCalledTimes(1);
  expect(result.current.data?.submission?.photo_title).toBeNull();
});
it('restores saved pending text after remount and does not lose unsaved edits on refresh', async () => {
  const fixture = photoFixture(
    makeSubmission({
      photo_title: 'Saved',
      photo_description: 'Mon chat dort.',
      photo_copy_revision: 2,
    }),
  );
  const { result } = await renderHook(() => useAssignmentPhoto(fixture.gateway, fixture.drafts));
  await waitFor(() => expect(result.current.copy.title).toBe('Saved'));
  await act(() => result.current.updateCopy('title', 'My edit'));
  await act(() => result.current.refresh());
  expect(result.current.copy.title).toBe('My edit');
});
it('stops upload/finalization on a conflicting text save and requires reviewing saved text', async () => {
  const { result, gateway } = await setup();
  gateway.saveCopy.mockRejectedValueOnce(new Error('photo_copy_conflict'));
  await act(() => result.current.updateCopy('description', 'My draft'));
  await act(() => result.current.submit());
  expect(result.current.copyConflict).toBe(true);
  expect(result.current.copy.description).toBe('My draft');
  expect(gateway.upload).not.toHaveBeenCalled();
  expect(gateway.finalize).not.toHaveBeenCalled();
  await act(() => result.current.useSavedCopy());
  expect(result.current.copyConflict).toBe(false);
  expect(result.current.copy.description).toBe('');
});
it('retains the draft if saving text fails, and rejects overlong text before reserving', async () => {
  const { result, gateway } = await setup();
  gateway.saveCopy.mockRejectedValueOnce(new Error('offline'));
  await act(() => result.current.updateCopy('title', 'My title'));
  await act(() => result.current.submit());
  expect(result.current.copy.title).toBe('My title');
  expect(gateway.upload).not.toHaveBeenCalled();
  gateway.reserve.mockClear();
  await act(() => result.current.updateCopy('title', 'x'.repeat(81)));
  await act(() => result.current.submit());
  expect(gateway.reserve).not.toHaveBeenCalled();
});
it('provides language-appropriate prompts without guessing word grammar', () => {
  expect(practicePlaceholder('fr', 'heureux')).toContain('« heureux »');
  expect(practicePlaceholder('en', 'running')).toContain('“running”');
  expect(practicePlaceholder(undefined, 'casa')).toContain('“casa”');
});
it('displays plain text without treating user content as markup, and omits empty metadata', async () => {
  const view = await render(<PhotoCopy photoTitle="<script>" photoDescription="Mon chat dort." />);
  expect(screen.getByText('<script>')).toBeVisible();
  expect(screen.getByText('Mon chat dort.')).toBeVisible();
  await view.rerender(<PhotoCopy />);
  expect(screen.queryByText('Mon chat dort.')).toBeNull();
});

it('retries an uncertain text acknowledgement without losing the draft or duplicating upload', async () => {
  const { result, gateway } = await setup();
  const save = gateway.saveCopy.getMockImplementation()!;
  gateway.saveCopy.mockImplementationOnce(async (...args) => {
    await save(...args);
    throw new Error('lost acknowledgement');
  });
  await act(() => result.current.updateCopy('title', 'My photo'));
  await act(() => result.current.submit());
  expect(result.current.copy.title).toBe('My photo');
  expect(gateway.upload).not.toHaveBeenCalled();
  await act(() => result.current.submit());
  expect(gateway.saveCopy).toHaveBeenCalledTimes(2);
  expect(gateway.upload).toHaveBeenCalledTimes(1);
  expect(result.current.data?.submission?.photo_copy_revision).toBe(1);
});
it('requires reviewing text that another device saved after the current preview', async () => {
  const { result, gateway } = await setup();
  const other = makeSubmission({ photo_title: 'Another device', photo_copy_revision: 1 });
  gateway.reserve.mockResolvedValueOnce(other);
  gateway.load.mockResolvedValueOnce({ ...result.current.data!, submission: other });
  await act(() => result.current.submit());
  expect(result.current.error).toContain('saved text changed');
  expect(result.current.copy.title).toBe('Another device');
  expect(gateway.upload).not.toHaveBeenCalled();
  expect(gateway.finalize).not.toHaveBeenCalled();
});
