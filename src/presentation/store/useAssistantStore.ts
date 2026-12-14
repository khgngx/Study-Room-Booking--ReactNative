import { create } from 'zustand';

import type { AssistantResult, RunAssistantInput } from '../../application/useCases';
import { useCases } from '../../di/container';

export type { AssistantResult, RunAssistantInput };

interface AssistantState {
  /** True when an AI service URL is configured: voice and model-backed intent/ranking are on. */
  hasModels: boolean;
  run: (input: RunAssistantInput) => Promise<AssistantResult>;
}

export const useAssistantStore = create<AssistantState>()(() => ({
  hasModels: useCases.runAssistant.hasModels,
  run: (input) => useCases.runAssistant.execute(input),
}));
