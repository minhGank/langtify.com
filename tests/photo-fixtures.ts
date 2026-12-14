import type { AssignmentPhoto, PhotoGateway, Submission } from '@/services/submissions';
import type { DraftStore } from '@/features/photos/use-assignment-photo';
export const photoUser = '45000000-0000-4000-8000-000000000001';
export const photoAssignment = '45000000-0000-4000-8000-000000000002';
export function makeSubmission(overrides: Partial<Submission> = {}): Submission {
  return {
    photo_title: null,
    photo_description: null,
    photo_copy_revision: 0,
    capture_kind: 'daily',
    id: '45000000-0000-4000-8000-000000000003',
    user_id: photoUser,
    daily_challenge_word_id: photoAssignment,
    daily_challenge_id: '45000000-0000-4000-8000-000000000004',
    concept_id: 'concept',
    vocabulary_term_id: 'target',
    reference_term_id: 'reference',
    target_term: 'la fenêtre',
    reference_term: 'window',
    storage_path: `${photoUser}/45000000-0000-4000-8000-000000000003.jpg`,
    status: 'pending',
    visibility: 'private',
    created_at: '2026-09-12T12:00:00Z',
    updated_at: '2026-09-12T12:00:00Z',
    expires_at: '2026-09-13T12:00:00Z',
    submitted_at: null,
    deleted_at: null,
    ...overrides,
  };
}
export function photoFixture(
  submission: Submission | null = null,
  context: Partial<AssignmentPhoto> = {},
) {
  let saved: AssignmentPhoto = {
    assignmentId: photoAssignment,
    conceptId: 'concept',
    cefrLevel: 'A2',
    targetLanguageId: 'fr',
    targetTerm: 'la fenêtre',
    referenceTerm: 'window',
    localDate: '2026-09-12',
    currentLocalDate: '2026-09-12',
    timezone: 'UTC',
    captureKind: submission?.capture_kind === 'historical' ? 'historical' : 'daily',
    canCapture: true,
    submission,
    ...context,
  };
  let uploaded = submission?.status === 'completed';
  const gateway = {
    rememberUploadedPhoto: jest.fn(),
    load: jest.fn(async () => saved),
    canChooseLibraryPhoto: jest.fn(async (): Promise<boolean> => true),
    reserve: jest.fn(async () => {
      saved = {
        ...saved,
        submission: saved.submission ?? makeSubmission({ capture_kind: saved.captureKind }),
      };
      return saved.submission!;
    }),
    saveCopy: jest.fn(
      async (_id: string, revision: number, copy: { title: string; description: string }) => {
        if (!saved.submission) throw new Error('Missing fixture submission.');
        if (
          (saved.submission.photo_title ?? '') === copy.title &&
          (saved.submission.photo_description ?? '') === copy.description
        )
          return saved.submission;
        if (saved.submission.photo_copy_revision !== revision)
          throw new Error('photo_copy_conflict');
        const row = {
          ...saved.submission,
          photo_title: copy.title || null,
          photo_description: copy.description || null,
          photo_copy_revision: revision + 1,
        };
        saved = { ...saved, submission: row };
        return row;
      },
    ),
    preview: jest.fn(async (): Promise<string | null> =>
      uploaded ? 'https://example.test/signed-photo' : null,
    ),
    upload: jest.fn(async () => {
      uploaded = true;
    }),
    finalize: jest.fn(async (_id: string, visibility: 'private' | 'public') => {
      const row = makeSubmission({
        ...saved.submission,
        capture_kind: saved.captureKind,
        status: 'completed',
        submitted_at: '2026-09-12T13:00:00Z',
        visibility,
      });
      saved = { ...saved, submission: row };
      return row;
    }),
    visibility: jest.fn(async (_id: string, visibility: 'private' | 'public') => {
      const row = makeSubmission({
        ...saved.submission,
        capture_kind: saved.captureKind,
        status: 'completed',
        submitted_at: '2026-09-12T13:00:00Z',
        visibility,
      });
      saved = { ...saved, submission: row };
      return row;
    }),
    beginDelete: jest.fn(async () => {
      const row = makeSubmission({ status: 'deleting', capture_kind: saved.captureKind });
      saved = { ...saved, submission: row };
      return row;
    }),
    removeObject: jest.fn(async () => {
      uploaded = false;
    }),
    finishDelete: jest.fn(async () => {
      saved = { ...saved, submission: null };
      return makeSubmission({
        capture_kind: saved.captureKind,
        status: 'deleted',
        deleted_at: '2026-09-12T13:00:00Z',
      });
    }),
  } satisfies PhotoGateway;
  const drafts = {
    load: jest.fn(async (): ReturnType<DraftStore['load']> => null),
    remove: jest.fn(),
  } satisfies DraftStore;
  return { gateway, drafts };
}
export const preparedPhoto = {
  uri: 'file:///prepared.jpg',
  bytes: new Uint8Array([255, 216, 255, 217]),
};
