import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';

/** Temporary files: the uploads and one folder per transcription. Emptied at start. */
export const WORK_DIRECTORY: AbsolutePath = '/work';

/** The speaker separation models, baked into the image by the Dockerfile. */
export const DIARIZATION_MODELS_DIRECTORY: AbsolutePath = '/models';
