import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PhotoReadTransient } from './photo-read-error';
import type {
  AssignmentPhoto,
  PhotoGateway,
  PhotoCopy,
  Submission,
  Visibility,
} from '@/services/submissions';
import type { PreparedPhoto } from './photo-files';
import { createServerCache, isolatedCacheKey, serverScope } from '@/lib/server-cache';
import { feedback } from '@/lib/haptics';

const assignments = createServerCache<AssignmentPhoto>({ maxEntries: 12 });
const assignmentTags = ['owner-photo', 'vocabulary', 'unfinished-photos', 'media'];
export function rememberCompletedAssignment(
  identity: { userId: string; token: string },
  data: AssignmentPhoto,
) {
  if (data.submission?.status !== 'completed' || data.submission.user_id !== identity.userId)
    return;
  assignments
    .entry(
      `${serverScope(identity.userId, identity.token)}:assignment:${data.assignmentId}:auto`,
      assignmentTags,
    )
    .set(data);
}

export type DraftStore = {
  load: () => Promise<PreparedPhoto | null>;
  remove: (uri?: string) => void;
};
const submissionCopy = (row?: Submission | null): PhotoCopy => ({
  title: row?.photo_title ?? '',
  description: row?.photo_description ?? '',
});
const cancelled = new Error('Photo operation cancelled.');
export function photoError(error: unknown) {
  const message =
    typeof error === 'object' && error !== null && 'message' in error ? error.message : '';
  if (message === 'review_saved_copy')
    return 'The saved text changed. Review it, then tap Add photo.';
  if (message === 'photo_copy_conflict')
    return 'The text changed on another device. Review the saved text before trying again.';
  if (message === 'invalid_photo_copy')
    return 'Use up to 80 characters for the title and 1,000 for the description, without control characters.';
  if (message === 'upload_expired')
    return 'This upload expired. Discard it, then take a new photo.';
  if (message === 'assignment_unavailable')
    return 'This word is no longer available. Return to Today and refresh.';
  if (message === 'review_uploaded_photo')
    return 'Your photo is ready to finish. Review it, then tap Add photo.';
  if (
    [
      'photo_capture_unavailable',
      'capture_kind_conflict',
      'historical_assignment_required',
      'past_word_requires_historical_capture',
    ].includes(String(message))
  )
    return 'You can’t add a photo here right now. Refresh Today or Past Words.';
  return 'We couldn’t confirm the change. Check your connection and refresh before trying again.';
}
export function useAssignmentPhoto(gateway: PhotoGateway, drafts: DraftStore, visible = true) {
  const key = gateway.cacheKey ?? isolatedCacheKey(gateway);
  const entry = useMemo(() => assignments.entry(key, assignmentTags), [key]);
  const [data, setData] = useState<AssignmentPhoto | null>(() => entry.getSnapshot().data);
  const [copy, setCopy] = useState<PhotoCopy>(() => submissionCopy(data?.submission));
  const copyDraft = useRef({
    value: copy,
    dirty: false,
    revision: data?.submission?.photo_copy_revision ?? 0,
  });
  const [copyConflict, setCopyConflict] = useState(false);
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [remoteUri, updateRemoteUri] = useState<string | null>(() => {
    const saved = entry.getSnapshot().data?.submission;
    return saved ? (gateway.cachedPreview?.(saved) ?? null) : null;
  });
  const currentRemoteUri = useRef(remoteUri);
  const setRemoteUri = useCallback((uri: string | null) => {
    currentRemoteUri.current = uri;
    updateRemoteUri(uri);
  }, []);
  const [loading, setLoading] = useState(!data);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Presentation only. A restored completed row is never a new success event.
  const [acknowledgedCompletionId, setAcknowledgedCompletionId] = useState<string | null>(null);
  const presentationRevision = useRef(0),
    lastAcknowledgedId = useRef<string | null>(null);
  const [isPublic, setPublic] = useState(data?.submission?.visibility === 'public');
  const visibleRef = useRef(visible),
    currentData = useRef<AssignmentPhoto | null>(data);
  const reading = useRef(false);
  const pendingRefresh = useRef(false);
  const previewRequest = useRef<AbortController | null>(null);
  const currentGateway = useRef(gateway),
    alive = useRef(true),
    working = useRef(false),
    generation = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      generation.current = generation.current + 1;
      previewRequest.current?.abort();
    };
  }, []);
  const refresh = useCallback(
    async function readPhoto(force = true): Promise<void> {
      if (!alive.current || !visibleRef.current || working.current || reading.current) return;
      reading.current = true;
      pendingRefresh.current = false;
      const request = ++generation.current;
      const controller = new AbortController();
      previewRequest.current = controller;
      setLoading(true);
      setError('');
      try {
        await entry.read((signal) => currentGateway.current.load(signal), {
          staleTime: Infinity,
          force,
          discardOnError: (cause) => !(cause instanceof PhotoReadTransient),
        });
        if (!alive.current || request !== generation.current) return;
        const snapshot = entry.getSnapshot();
        const fresh = snapshot.data;
        if (snapshot.error && fresh) throw new PhotoReadTransient();
        if (!fresh || snapshot.error || snapshot.retired) throw new Error('Photo unavailable.');
        const saved = fresh.submission;
        const uri =
          saved && saved.status !== 'deleted'
            ? await currentGateway.current.preview(saved, controller.signal)
            : null;
        const local =
          saved?.status === 'completed' || saved?.status === 'deleting'
            ? null
            : await drafts.load();
        if (!alive.current || request !== generation.current || pendingRefresh.current) return;
        currentData.current = fresh;
        setData(fresh);
        if (!copyDraft.current.dirty || saved?.status === 'completed') {
          copyDraft.current = {
            value: submissionCopy(saved),
            dirty: false,
            revision: saved?.photo_copy_revision ?? 0,
          };
          setCopy(copyDraft.current.value);
        }
        // preview() returns already downloaded, session-scoped pixels. It never
        // exposes a signed capability to the Image component or starts a timer.
        setRemoteUri(uri);
        if (saved?.status === 'completed' || saved?.status === 'deleting') {
          drafts.remove();
          setPhoto(null);
        } else setPhoto((previous) => local ?? previous);
        if (saved?.status === 'completed') setPublic(saved.visibility === 'public');
        setError('');
      } catch (cause) {
        if (alive.current && request === generation.current) {
          setError(photoError(cause));
          const saved = entry.getSnapshot().data?.submission;
          const cached =
            cause instanceof PhotoReadTransient && saved?.status === 'completed'
              ? currentGateway.current.cachedPreview?.(saved)
              : null;
          setRemoteUri(cached ?? null);
          if (!entry.getSnapshot().data) {
            currentData.current = null;
            setData(null);
          }
        }
      } finally {
        if (alive.current && request === generation.current) {
          reading.current = false;
          previewRequest.current = null;
          setLoading(false);
          if (pendingRefresh.current && visibleRef.current && !working.current)
            void readPhoto(false);
        }
      }
    },
    [drafts, entry, setRemoteUri],
  );
  useEffect(() => {
    let invalidation = entry.getSnapshot().invalidation;
    const unsubscribe = entry.subscribe(() => {
      const snapshot = entry.getSnapshot();
      if (snapshot.invalidation !== invalidation) {
        invalidation = snapshot.invalidation;
        setRemoteUri(null);
        if (snapshot.retired) {
          presentationRevision.current++;
          setAcknowledgedCompletionId(null);
          generation.current++;
          previewRequest.current?.abort();
          reading.current = false;
          currentData.current = null;
          setData(null);
        } else if (reading.current || working.current) pendingRefresh.current = true;
        else if (visibleRef.current) void refresh(false);
      }
    });
    return unsubscribe;
  }, [entry, refresh, setRemoteUri]);
  useEffect(() => {
    if (visible) return entry.retain();
  }, [entry, visible]);
  useEffect(() => {
    currentGateway.current = gateway;
    presentationRevision.current++;
    generation.current++;
    previewRequest.current?.abort();
    reading.current = false;
    const status = entry.getSnapshot().data?.submission?.status;
    const revision = generation.current;
    void Promise.resolve().then(() => {
      if (alive.current && generation.current === revision) {
        setAcknowledgedCompletionId(null);
        void refresh(status === 'pending' || status === 'deleting');
      }
    });
  }, [gateway, refresh, entry]);
  useEffect(() => {
    visibleRef.current = visible;
    if (visible) {
      const status = currentData.current?.submission?.status;
      const revision = generation.current;
      void Promise.resolve().then(() => {
        if (!alive.current || generation.current !== revision) return;
        if (status === 'pending' || status === 'deleting') void refresh();
        else if (
          !currentData.current ||
          !Number.isFinite(entry.getSnapshot().updatedAt) ||
          (status === 'completed' && !currentRemoteUri.current)
        )
          void refresh(false);
      });
    } else {
      presentationRevision.current++;
      generation.current++;
      previewRequest.current?.abort();
      reading.current = false;
      const revision = generation.current;
      void Promise.resolve().then(() => {
        if (alive.current && generation.current === revision) {
          setAcknowledgedCompletionId(null);
          setLoading(false);
        }
      });
    }
  }, [visible, refresh, entry]);
  const run = useCallback(
    async (action: (check: () => void) => Promise<void>) => {
      if (!alive.current || working.current) return;
      working.current = true;
      reading.current = false;
      generation.current = generation.current + 1;
      setBusy(true);
      setError('');
      const check = () => {
        if (!alive.current) throw cancelled;
      };
      let failure = '';
      try {
        await action(check);
      } catch (cause) {
        if (cause !== cancelled) failure = photoError(cause);
      } finally {
        working.current = false;
        if (alive.current) {
          await refresh();
          if (alive.current) {
            setBusy(false);
            if (failure) setError(failure);
          }
        }
      }
    },
    [refresh],
  );
  const submit = () =>
    run(async (check) => {
      const presentation = presentationRevision.current;
      const startedGateway = currentGateway.current;
      const draft = { ...copyDraft.current, value: { ...copyDraft.current.value } };
      const title = draft.value.title.trim();
      const description = draft.value.description.replace(/\r\n?/g, '\n').trim();
      if (
        [...title].length > 80 ||
        [...description].length > 1000 ||
        /[\u0000-\u001f\u007f]/u.test(title) ||
        /[\u0000-\u0009\u000b-\u001f\u007f]/u.test(description)
      )
        throw new Error('invalid_photo_copy');
      const saved = await currentGateway.current.reserve();
      check();
      if (saved.status === 'completed') return;
      if (saved.status !== 'pending') throw new Error('submission_unavailable');
      if (
        !draft.dirty &&
        ((saved.photo_title ?? '') !== draft.value.title ||
          (saved.photo_description ?? '') !== draft.value.description)
      )
        throw new Error('review_saved_copy');
      const existing = await currentGateway.current.preview(saved);
      check();
      if (existing) {
        // Never finalize another device's upload before showing that actual image.
        if (!remoteUri || data?.submission?.id !== saved.id)
          throw new Error('review_uploaded_photo');
      }
      if (draft.dirty) {
        try {
          const updated = await currentGateway.current.saveCopy(saved.id, draft.revision, {
            title,
            description,
          });
          check();
          copyDraft.current = {
            value: submissionCopy(updated),
            dirty: false,
            revision: updated.photo_copy_revision,
          };
          setCopy(copyDraft.current.value);
          setCopyConflict(false);
        } catch (cause) {
          if (
            alive.current &&
            typeof cause === 'object' &&
            cause !== null &&
            'message' in cause &&
            cause.message === 'photo_copy_conflict'
          )
            setCopyConflict(true);
          throw cause;
        }
      }
      if (!existing) {
        if (!photo) throw new Error('No photo to upload.');
        // Revalidate server-owned daily/historical admission for a restored
        // library draft. Already-uploaded recovery never uploads another object.
        if (photo.source === 'library' && !(await currentGateway.current.canChooseLibraryPhoto()))
          throw new Error('photo_capture_unavailable');
        check();
        await currentGateway.current.upload(saved, photo.bytes);
        check();
      }
      const finalized = await currentGateway.current.finalize(
        saved.id,
        isPublic ? 'public' : 'private',
      );
      check();
      // Install the authoritative completed row immediately. The canonical post
      // can use the exact uploaded pixels without waiting for another download.
      if (
        finalized.status === 'completed' &&
        startedGateway === currentGateway.current &&
        !entry.getSnapshot().retired &&
        currentData.current
      ) {
        if (!existing && photo) startedGateway.rememberUploadedPhoto?.(finalized, photo.bytes);
        const complete = { ...currentData.current, submission: finalized, canCapture: false };
        entry.set(complete);
        currentData.current = complete;
        setData(complete);
      }
      if (
        finalized.status === 'completed' &&
        visibleRef.current &&
        presentation === presentationRevision.current &&
        startedGateway === currentGateway.current &&
        lastAcknowledgedId.current !== finalized.id
      ) {
        lastAcknowledgedId.current = finalized.id;
        setAcknowledgedCompletionId(finalized.id);
        // One acknowledgement for the photo; the asynchronous XP receipt never
        // adds a second vibration for the same completion.
        feedback.success();
      }
    });
  const changeVisibility = (visibility: Visibility) =>
    run(async (check) => {
      if (!data?.submission) return;
      await currentGateway.current.visibility(data.submission.id, visibility);
      check();
    });
  const deletePhoto = () =>
    run(async (check) => {
      setAcknowledgedCompletionId(null);
      if (data?.submission) {
        const saved = await currentGateway.current.beginDelete(data.submission.id);
        check();
        if (saved.status !== 'deleted') {
          await currentGateway.current.removeObject(saved);
          check();
          await currentGateway.current.finishDelete(saved.id);
          check();
        }
      }
      drafts.remove();
      setPhoto(null);
      setRemoteUri(null);
      setPublic(false);
      copyDraft.current = { value: submissionCopy(), dirty: false, revision: 0 };
      setCopy(copyDraft.current.value);
      setCopyConflict(false);
    });
  const acceptPhoto = (prepared: PreparedPhoto) => {
    if (!alive.current) {
      drafts.remove(prepared.uri);
      return;
    }
    generation.current++;
    reading.current = false;
    previewRequest.current?.abort();
    setLoading(false);
    setPhoto(prepared);
    setPublic(false);
    setError('');
  };
  const retake = () => {
    generation.current++;
    reading.current = false;
    previewRequest.current?.abort();
    setLoading(false);
    drafts.remove();
    setPhoto(null);
    setPublic(false);
  };
  const updateCopy = (field: keyof PhotoCopy, value: string) => {
    if (working.current || data?.submission?.status === 'completed') return;
    copyDraft.current = {
      ...copyDraft.current,
      value: { ...copyDraft.current.value, [field]: value },
      dirty: true,
    };
    setCopy(copyDraft.current.value);
  };
  const useSavedCopy = () => {
    if (working.current) return;
    copyDraft.current = {
      value: submissionCopy(currentData.current?.submission),
      dirty: false,
      revision: currentData.current?.submission?.photo_copy_revision ?? 0,
    };
    setCopy(copyDraft.current.value);
    setCopyConflict(false);
    setError('');
  };
  return {
    data,
    copy,
    updateCopy,
    copyConflict,
    useSavedCopy,
    photo,
    remoteUri: visible ? remoteUri : null,
    loading,
    busy,
    error,
    acknowledgedCompletionId,
    isPublic,
    setPublic,
    refresh,
    submit,
    changeVisibility,
    deletePhoto,
    acceptPhoto,
    retake,
  };
}
