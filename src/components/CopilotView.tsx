import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Lock, RotateCcw, Send, Sparkles, User } from 'lucide-react';
import type { BootstrapPayload, FPLPlayer, FPLTeam, ManagerProfile } from '../types/fpl.ts';
import { computeBgwDgwMatrix, formatWhole } from '../utils/fplEngine.ts';

interface CopilotViewProps {
  bootstrap: BootstrapPayload;
  manager: ManagerProfile;
  playersById: Map<number, FPLPlayer>;
  teamsById: Map<number, FPLTeam>;
  isPro: boolean;
  onRequestPro: (featureLabel: string) => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

function renderFormattedText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <React.Fragment key={lineIdx}>
        {parts.map((part, partIdx) => {
          if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return (
              <strong key={partIdx} className="font-semibold text-white">
                {part.slice(2, -2)}
              </strong>
            );
          }
          return <React.Fragment key={partIdx}>{part}</React.Fragment>;
        })}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

export const CopilotView: React.FC<CopilotViewProps> = ({
  bootstrap,
  manager,
  playersById,
  teamsById,
  isPro,
  onRequestPro,
}) => {
  const storageKey = `fpl_oracle_copilot_used_gw_${bootstrap.currentGw}`;
  const [freeUsedThisGw, setFreeUsedThisGw] = useState<boolean>(() => {
    try {
      return localStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      setFreeUsedThisGw(localStorage.getItem(storageKey) === '1');
    } catch {
      setFreeUsedThisGw(false);
    }
  }, [storageKey]);

  const welcomeMessage = useMemo<ChatMessage>(
    () => ({
      id: `welcome-${manager.id}-${bootstrap.nextGw}`,
      role: 'assistant',
      content: `Ready to analyze **${manager.teamName}** for GW ${bootstrap.nextGw}. Ask about captaincy splits, injury replacements, or your BGW/DGW chip window — I have your exact 15-man squad, bank (£${manager.bank.toFixed(1)}m), and upcoming fixtures loaded.`,
    }),
    [manager.id, manager.teamName, manager.bank, bootstrap.nextGw]
  );

  const [messages, setMessages] = useState<ChatMessage[]>([welcomeMessage]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].id.startsWith('welcome-')) {
        return [welcomeMessage];
      }
      return prev;
    });
  }, [welcomeMessage]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const squadContextSummary = useMemo(() => {
    const matrix = computeBgwDgwMatrix(
      bootstrap.teams,
      bootstrap.fixtures,
      bootstrap.nextGw,
      manager.picks.map((p) => p.playerId),
      playersById
    );
    const rosterLines = manager.picks.map((pk) => {
      const p = playersById.get(pk.playerId);
      if (!p) return '';
      const t = teamsById.get(p.teamId)?.shortName ?? 'PL';
      const role = pk.position <= 11 ? (pk.isCaptain ? 'Starter (C)' : 'Starter') : `Bench #${pk.position - 11}`;
      const news = p.news ? ` [News: ${p.news}]` : '';
      return `- ${p.webName} (${t}, ${p.position}, £${p.price.toFixed(1)}m, ${role}, xPts ${p.xPts.toFixed(1)}, Form ${formatWhole(p.form)})${news}`;
    });

    return [
      `Season: ${bootstrap.seasonLabel} | Current GW: ${bootstrap.currentGw} | Next GW: ${bootstrap.nextGw}`,
      `Team: ${manager.teamName} | OR: #${manager.overallRank.toLocaleString()} | Bank: £${manager.bank.toFixed(1)}m | Free Transfers: ${manager.freeTransfers}`,
      `Chip Radar: ${matrix.recommendation.pillLabel} (${matrix.recommendation.rationale})`,
      'Squad:',
      ...rosterLines,
    ].join('\n');
  }, [bootstrap, manager, playersById, teamsById]);

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;

    // Free Tier gets exactly 1 free custom chat prompt per Gameweek
    if (!isPro && freeUsedThisGw) {
      onRequestPro(`Unlimited FPL Copilot Prompts (GW ${bootstrap.currentGw} free prompt used)`);
      return;
    }

    const historyForApi = messages
      .filter((m) => !m.id.startsWith('welcome-') && m.content.trim().length > 0)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now() + 1}`;

    setErrorMsg(null);
    setLastFailedPrompt(null);
    setMessages((prev) => [...prev, { id: userMsgId, role: 'user', content: trimmed }]);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          squadContext: squadContextSummary,
          history: historyForApi,
          stream: true,
        }),
      });

      const contentType = res.headers.get('content-type') || '';

      if (!res.ok) {
        let errText = 'Unable to get Copilot response right now.';
        try {
          const errJson = (await res.json()) as { error?: string };
          if (errJson.error) errText = errJson.error;
        } catch {
          // ignore non-json error body
        }
        throw new Error(errText);
      }

      if (contentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';
        let assistantAdded = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const dataLines = frame
              .split('\n')
              .filter((l) => l.startsWith('data:'))
              .map((l) => l.slice(5).trim());
            if (dataLines.length === 0) continue;

            const raw = dataLines.join('\n');
            try {
              const parsed = JSON.parse(raw) as { delta?: string; error?: string; done?: boolean };
              if (parsed.error) {
                throw new Error(parsed.error);
              }
              if (parsed.delta) {
                accumulated += parsed.delta;
                if (!assistantAdded) {
                  assistantAdded = true;
                  setMessages((prev) => [
                    ...prev,
                    { id: assistantMsgId, role: 'assistant', content: accumulated },
                  ]);
                } else {
                  setMessages((prev) =>
                    prev.map((m) => (m.id === assistantMsgId ? { ...m, content: accumulated } : m))
                  );
                }
              }
            } catch (parseErr) {
              if (parseErr instanceof Error && parseErr.message && !parseErr.message.includes('JSON')) {
                throw parseErr;
              }
            }
          }
        }

        if (!accumulated.trim()) {
          throw new Error('Copilot returned an empty response. Please try again.');
        }
      } else {
        const data = (await res.json()) as { reply?: string; error?: string };
        if (!data.reply) {
          throw new Error(data.error || 'Unable to get Copilot response right now.');
        }
        setMessages((prev) => [
          ...prev,
          { id: assistantMsgId, role: 'assistant', content: data.reply! },
        ]);
      }

      if (!isPro) {
        setFreeUsedThisGw(true);
        try {
          localStorage.setItem(storageKey, '1');
        } catch {
          // ignore storage quota
        }
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
      setLastFailedPrompt(trimmed);
      setErrorMsg(err instanceof Error ? err.message : 'Network error reaching FPL Copilot.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetChat = () => {
    setMessages([welcomeMessage]);
    setErrorMsg(null);
    setLastFailedPrompt(null);
  };

  const quickPrompts = [
    `Who is the highest-EV captain for GW ${bootstrap.nextGw}?`,
    'Should I sell flagged injury doubts or roll my transfer?',
    'Map my best Bench Boost & Free Hit strategy over the next 6 GWs.',
  ];

  const isLockedForFree = !isPro && freeUsedThisGw;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            FPL Copilot
          </h1>
          <p className="text-sm text-slate-400">
            Context-aware FPL strategist synced to {manager.teamName} · GW {bootstrap.nextGw}
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono text-slate-300">
          {messages.length > 1 && (
            <button
              type="button"
              onClick={handleResetChat}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-[11px] font-sans text-slate-300 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              New Chat
            </button>
          )}
          {isPro ? (
            <span className="text-emerald-400 font-semibold">Pro Pass · Unlimited Prompts</span>
          ) : freeUsedThisGw ? (
            <span className="text-amber-300">0/1 free prompt left for GW {bootstrap.currentGw}</span>
          ) : (
            <span className="text-sky-400">1/1 free custom prompt available for GW {bootstrap.currentGw}</span>
          )}
        </div>
      </div>

      {/* Quick Starter Prompts */}
      <div className="flex flex-wrap gap-2">
        {quickPrompts.map((qp) => (
          <button
            key={qp}
            type="button"
            onClick={() => sendPrompt(qp)}
            disabled={loading}
            className="rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-3 py-1.5 text-xs text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
          >
            {qp}
          </button>
        ))}
      </div>

      {/* Chat Transcript Container */}
      <section className="flex flex-col rounded-xl border border-slate-800 bg-[#11192C] overflow-hidden">
        <div className="h-[420px] overflow-y-auto p-4 sm:p-5 space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {msg.role === 'assistant' && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                  <Bot className="h-4 w-4" />
                </div>
              )}
              <div
                className={`max-w-[82%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-sky-500 text-slate-950 font-medium whitespace-pre-line'
                    : 'border border-slate-800 bg-slate-950/80 text-slate-200'
                }`}
              >
                {msg.role === 'assistant' ? renderFormattedText(msg.content) : msg.content}
              </div>
              {msg.role === 'user' && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-300">
                  <User className="h-4 w-4" />
                </div>
              )}
            </div>
          ))}

          {loading && messages[messages.length - 1]?.role !== 'assistant' && (
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                <Sparkles className="h-4 w-4 animate-pulse" />
              </div>
              <span>Analyzing fixtures, xPts projections, and injury flags...</span>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {errorMsg && (
          <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2 text-xs text-rose-200">
            <span>{errorMsg}</span>
            {lastFailedPrompt && (
              <button
                type="button"
                onClick={() => sendPrompt(lastFailedPrompt)}
                disabled={loading}
                className="rounded-md border border-rose-400/40 bg-rose-500/20 hover:bg-rose-500/30 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {/* Composer / Free-Tier Gate */}
        <div className="border-t border-slate-800 bg-slate-950/70 p-3.5">
          {isLockedForFree ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-indigo-400/30 bg-indigo-950/30 px-4 py-3">
              <div className="text-xs text-slate-200">
                <span className="font-semibold text-white">
                  You&apos;ve used your 1 free GW {bootstrap.currentGw} Copilot prompt.
                </span>{' '}
                Upgrade to Pro (₦1,000/mo) for unlimited tactical Q&amp;A every Gameweek.
              </div>
              <button
                type="button"
                onClick={() => onRequestPro('Unlimited FPL Copilot Tactical Q&A')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 border border-indigo-400/30 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                Unlock Unlimited Copilot
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendPrompt(input);
              }}
              className="flex gap-2.5"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about transfers, captaincy, bench order, or chip timing..."
                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading || input.trim().length < 2}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                Ask
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
};
