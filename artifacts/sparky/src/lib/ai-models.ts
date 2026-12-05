export interface AiModelOption {
  id: string;
  name: string;
  note?: string;
  recommended?: boolean;
}

export interface AiProviderOption {
  id: string;
  name: string;
  tagline: string;
  models: AiModelOption[];
}

// The tutor model catalog shown during onboarding. Selections are stored with
// the project. Sparky currently uses its managed provider keys, so a selection
// is a saved preference until a matching key is configured on the server.
export const AI_PROVIDERS: AiProviderOption[] = [
  {
    id: "anthropic",
    name: "Anthropic",
    tagline: "Claude models, strong at careful explanations.",
    models: [
      { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", note: "Balanced speed and depth", recommended: true },
      { id: "claude-opus-4-1", name: "Claude Opus 4.1", note: "Deepest reasoning" },
      { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", note: "Fastest responses" },
    ],
  },
  {
    id: "openai",
    name: "OpenAI",
    tagline: "GPT models with broad language coverage.",
    models: [
      { id: "gpt-5-1", name: "GPT-5.1", note: "General purpose", recommended: true },
      { id: "gpt-5-mini", name: "GPT-5 mini", note: "Lower latency" },
      { id: "o4-mini", name: "o4-mini", note: "Reasoning focused" },
    ],
  },
  {
    id: "google",
    name: "Google Gemini",
    tagline: "The managed default for this workspace.",
    models: [
      { id: "gemini-2-5-flash", name: "Gemini 2.5 Flash", note: "Fast and economical", recommended: true },
      { id: "gemini-2-5-pro", name: "Gemini 2.5 Pro", note: "Longer context" },
      { id: "gemini-2-0-flash", name: "Gemini 2.0 Flash", note: "Stable fallback" },
    ],
  },
  {
    id: "github",
    name: "GitHub Copilot",
    tagline: "Use a Copilot subscription key.",
    models: [
      { id: "copilot-gpt-5", name: "Copilot GPT-5", note: "Requires a Copilot key" },
      { id: "copilot-claude-sonnet-4-5", name: "Copilot Claude Sonnet 4.5", note: "Requires a Copilot key" },
    ],
  },
  {
    id: "opencode",
    name: "OpenCode",
    tagline: "Route through an OpenCode gateway key.",
    models: [
      { id: "opencode-default", name: "OpenCode default", note: "Uses your gateway default" },
      { id: "opencode-zen", name: "OpenCode Zen", note: "Requires a Zen key" },
    ],
  },
];

export const DEFAULT_PROVIDER = "anthropic";
export const DEFAULT_MODEL = "claude-sonnet-4-5";

export function providerById(id: string): AiProviderOption | undefined {
  return AI_PROVIDERS.find((p) => p.id === id);
}

export function modelLabel(providerId: string | null | undefined, modelId: string | null | undefined): string | null {
  if (!modelId) return null;
  const provider = providerById(providerId ?? "");
  const model = provider?.models.find((m) => m.id === modelId);
  return model?.name ?? modelId;
}
