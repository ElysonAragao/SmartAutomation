'use client';

import React from 'react';
import {
  Layers,
  Calendar,
  Timer,
  XCircle,
  Pencil,
  Trash2,
  Activity,
  Power
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';

export interface RelayGroup {
  id: string;
  name: string;
  relayIds: number[];
  createdAt?: number;
}

export interface GroupTimer {
  type: 'delay_on' | 'on_for' | 'delay_off';
  timeLeft: number;
  totalDuration: number;
}

interface RelaySummary {
  id: number;
  label: string;
  is_on: boolean;
}

interface GroupCardProps {
  group: RelayGroup;
  relays: RelaySummary[];
  onToggleGroup: (group: RelayGroup, newState: boolean) => void;
  onRenameGroup: (groupId: string, newName: string) => void;
  onEditGroup: (group: RelayGroup) => void;
  onDeleteGroup: (group: RelayGroup) => void;
  isLoading?: boolean;
  activeTimer?: GroupTimer;
  onStartTimer: (groupId: string, type: 'delay_on' | 'on_for' | 'delay_off', seconds: number) => void;
  onCancelTimer: (groupId: string) => void;
  onOpenSchedule: (group: RelayGroup) => void;
}

export function GroupCard({
  group,
  relays,
  onToggleGroup,
  onRenameGroup,
  onEditGroup,
  onDeleteGroup,
  isLoading,
  activeTimer,
  onStartTimer,
  onCancelTimer,
  onOpenSchedule
}: GroupCardProps) {
  const [showTimerPanel, setShowTimerPanel] = React.useState(false);
  const [timerSeconds, setTimerSeconds] = React.useState<number>(10);

  const sortedRelayIds = [...(group.relayIds || [])].sort((a, b) => a - b);
  const memberRelays = sortedRelayIds
    .map((rid) => relays.find((r) => r.id === rid))
    .filter((r): r is RelaySummary => Boolean(r));

  const totalCount = sortedRelayIds.length;
  const activeCount = memberRelays.filter((r) => r.is_on).length;
  const allOn = totalCount > 0 && activeCount === totalCount;
  const partialOn = activeCount > 0 && activeCount < totalCount;

  const getTimerLabel = () => {
    if (!activeTimer) return '';
    switch (activeTimer.type) {
      case 'delay_on':
        return `Ligando grupo em ${activeTimer.timeLeft}s`;
      case 'on_for':
        return `Grupo ligado por ${activeTimer.timeLeft}s`;
      case 'delay_off':
        return `Desligando grupo em ${activeTimer.timeLeft}s`;
    }
  };

  const getTimerColorClass = () => {
    if (!activeTimer) return '';
    switch (activeTimer.type) {
      case 'delay_on':
        return 'from-amber-500/20 to-orange-500/10 border-orange-500/50 text-orange-400';
      case 'on_for':
        return 'from-emerald-500/20 to-teal-500/10 border-emerald-500/50 text-emerald-400';
      case 'delay_off':
        return 'from-rose-500/20 to-red-500/10 border-rose-500/50 text-red-400';
    }
  };

  const statusText =
    totalCount === 0
      ? 'Sem interruptores'
      : allOn
      ? `Todos Ativos (${activeCount}/${totalCount})`
      : partialOn
      ? `${activeCount}/${totalCount} Ativos`
      : `Inativo (0/${totalCount})`;

  return (
    <motion.div
      whileHover={{ y: -4 }}
      className={cn(
        'relative p-5 rounded-3xl border transition-all duration-300 overflow-hidden flex flex-col justify-between min-h-[240px]',
        allOn
          ? 'bg-gradient-to-br from-indigo-500/20 to-purple-500/10 border-indigo-500/50 shadow-lg shadow-indigo-500/10'
          : partialOn
          ? 'bg-gradient-to-br from-amber-500/10 to-indigo-500/10 border-amber-500/40 shadow-lg shadow-amber-500/5'
          : 'bg-slate-900/50 border-slate-800 hover:border-slate-700'
      )}
    >
      {allOn && (
        <div className="absolute -right-10 -bottom-10 w-32 h-32 bg-indigo-500/20 blur-3xl rounded-full pointer-events-none" />
      )}

      {/* Top Bar */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="flex items-center gap-2.5">
          <div
            className={cn(
              'p-2.5 rounded-2xl',
              allOn
                ? 'bg-indigo-500 text-white'
                : partialOn
                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                : 'bg-slate-800 text-slate-400'
            )}
          >
            <Layers className="w-5 h-5" />
          </div>
          <div className="flex items-center gap-1.5">
            {(allOn || partialOn) && (
              <span
                className={cn(
                  'flex h-2 w-2 rounded-full animate-pulse',
                  allOn ? 'bg-emerald-500' : 'bg-amber-400'
                )}
              />
            )}
            <span
              className={cn(
                'text-[11px] font-extrabold uppercase tracking-wider',
                allOn
                  ? 'text-emerald-400'
                  : partialOn
                  ? 'text-amber-400'
                  : 'text-slate-500'
              )}
            >
              {statusText}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenSchedule(group);
            }}
            className="p-2 rounded-xl bg-slate-800/80 border border-slate-700/50 text-blue-400 hover:text-blue-300 hover:bg-slate-700/80 hover:border-blue-500/40 transition-all"
            title="Programação Semanal do Grupo"
          >
            <Calendar className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowTimerPanel((prev) => !prev);
            }}
            disabled={totalCount === 0}
            className={cn(
              'p-2 rounded-xl border transition-all disabled:opacity-40',
              showTimerPanel
                ? 'bg-indigo-500/30 border-indigo-500/60 text-indigo-300'
                : 'bg-slate-800/80 border-slate-700/50 text-amber-400 hover:text-amber-300 hover:bg-slate-700/80 hover:border-amber-500/40'
            )}
            title="Temporizador Rápido do Grupo"
          >
            <Timer className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEditGroup(group);
            }}
            className="p-2 rounded-xl bg-slate-800/80 border border-slate-700/50 text-slate-300 hover:text-white hover:bg-slate-700/80 transition-all"
            title="Editar interruptores do grupo"
          >
            <Pencil className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteGroup(group);
            }}
            className="p-2 rounded-xl bg-slate-800/80 border border-slate-700/50 text-rose-400 hover:text-rose-300 hover:bg-rose-500/15 hover:border-rose-500/40 transition-all"
            title="Excluir grupo"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Group Name & Member Chips */}
      <div className="mb-3">
        <input
          key={group.name}
          type="text"
          defaultValue={group.name}
          placeholder="Nome do grupo..."
          onBlur={(e) => {
            const trimmed = e.target.value.trim();
            if (trimmed && trimmed !== group.name) {
              onRenameGroup(group.id, trimmed);
            } else {
              e.target.value = group.name;
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="text-lg font-extrabold text-white bg-transparent outline-none w-full border-b border-transparent focus:border-indigo-500/50 transition-all hover:bg-white/5 px-1 -ml-1 rounded mb-2"
        />

        <div className="flex flex-wrap gap-1.5">
          {memberRelays.length > 0 ? (
            memberRelays.map((relay) => (
              <span
                key={relay.id}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border',
                  relay.is_on
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    : 'bg-slate-950/60 border-slate-800 text-slate-400'
                )}
              >
                <span
                  className={cn(
                    'w-1.5 h-1.5 rounded-full',
                    relay.is_on ? 'bg-emerald-400' : 'bg-slate-600'
                  )}
                />
                <span className="font-mono text-[10px] opacity-75">
                  #{String(relay.id).padStart(2, '0')}
                </span>
                <span className="truncate max-w-[110px]">
                  {relay.label === '...' ? `Int. ${relay.id}` : relay.label}
                </span>
              </span>
            ))
          ) : (
            <span className="text-xs text-slate-500 italic">
              Nenhum interruptor selecionado
            </span>
          )}
        </div>
      </div>

      {/* Controls Area */}
      <AnimatePresence mode="wait">
        {activeTimer ? (
          <motion.div
            key="group-active-timer"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className={cn(
              'p-3 rounded-2xl border bg-gradient-to-br flex items-center justify-between shadow-inner',
              getTimerColorClass()
            )}
          >
            <div className="flex-1 mr-2">
              <span className="text-xs font-mono font-bold tracking-tight block">
                {getTimerLabel()}
              </span>
              <div className="w-full bg-slate-950/60 rounded-full h-1.5 mt-1.5 overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-1000',
                    activeTimer.type === 'delay_on'
                      ? 'bg-amber-500'
                      : activeTimer.type === 'on_for'
                      ? 'bg-emerald-500'
                      : 'bg-rose-500'
                  )}
                  style={{
                    width: `${(activeTimer.timeLeft / activeTimer.totalDuration) * 100}%`
                  }}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => onCancelTimer(group.id)}
              className="text-slate-400 hover:text-rose-500 active:scale-90 transition-all"
              title="Cancelar Temporização do Grupo"
            >
              <XCircle className="w-5 h-5" />
            </button>
          </motion.div>
        ) : showTimerPanel ? (
          <motion.div
            key="group-timer-options"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="space-y-3 pt-2 border-t border-slate-800/60"
          >
            <div className="flex items-center justify-between bg-slate-800/80 p-2.5 rounded-xl border border-slate-700">
              <span className="text-xs font-bold text-slate-300 uppercase">Tempo:</span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={timerSeconds}
                  onChange={(e) =>
                    setTimerSeconds(Math.max(1, parseInt(e.target.value) || 0))
                  }
                  className="w-16 bg-slate-900 rounded-lg py-1 px-2 text-right text-sm font-mono font-bold text-white outline-none border border-slate-700 focus:border-indigo-500 transition-colors"
                  min="1"
                />
                <span className="text-xs text-slate-400 font-bold uppercase">seg</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  onStartTimer(group.id, 'delay_on', timerSeconds);
                  setShowTimerPanel(false);
                }}
                className="py-2.5 px-1 rounded-xl text-[10px] sm:text-xs font-bold bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/20 hover:border-amber-500/40 transition-all text-center leading-tight"
              >
                Ligar em
              </button>
              <button
                type="button"
                onClick={() => {
                  onStartTimer(group.id, 'on_for', timerSeconds);
                  setShowTimerPanel(false);
                }}
                className="py-2.5 px-1 rounded-xl text-[10px] sm:text-xs font-bold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 hover:border-emerald-500/40 transition-all text-center leading-tight"
              >
                Ligar por
              </button>
              <button
                type="button"
                onClick={() => {
                  onStartTimer(group.id, 'delay_off', timerSeconds);
                  setShowTimerPanel(false);
                }}
                className="py-2.5 px-1 rounded-xl text-[10px] sm:text-xs font-bold bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 hover:border-rose-500/40 transition-all text-center leading-tight"
              >
                Desligar em
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="group-standard-controls"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="grid grid-cols-2 gap-2.5 pt-2"
          >
            <button
              type="button"
              onClick={() => onToggleGroup(group, true)}
              disabled={isLoading || totalCount === 0}
              className="py-3 rounded-2xl font-extrabold text-sm bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white border border-emerald-500/50 shadow-lg shadow-emerald-600/20 transition-all flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              {isLoading ? (
                <Activity className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <Power className="w-4 h-4" /> Ligar
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onToggleGroup(group, false)}
              disabled={isLoading || totalCount === 0}
              className="py-3 rounded-2xl font-extrabold text-sm bg-red-600/90 hover:bg-red-500 active:scale-[0.98] text-white border border-red-500/50 shadow-lg shadow-red-600/20 transition-all flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              {isLoading ? (
                <Activity className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <Power className="w-4 h-4" /> Desligar
                </>
              )}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
