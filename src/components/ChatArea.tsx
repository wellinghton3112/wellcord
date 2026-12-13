"use client";
import { MAX_MESSAGE_CHARS } from "@/lib/chat-types";
import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import {
  Hash, Send, Smile, Phone, Video, Pin, UserPlus, Menu,
  Search, Plus, ChevronUp, ChevronDown, Loader2, BarChart3, X, Check, ArrowDown, Bookmark, Timer, Volume2,
} from "lucide-react";
import type { Channel, DMConversation, DMMessage, Message, PendingFile, Poll, PresenceUser, ReactionMap, ReplyTarget } from "@/lib/chat-types";
import type { TypingUser } from "@/hooks/useTyping";
import { useVoice } from "@/context/VoiceContext";
import { getCommandSuggestions } from "@/lib/slash-commands";
import { useBookmarks } from "@/components/modals/BookmarksModal";
import Avatar from "@/components/Avatar";
import VoiceChannel from "@/components/VoiceChannel";
import { MessageSkeleton } from "@/components/Skeleton";
import { useAppStore } from "@/stores/useAppStore";
import { useModalStore } from "@/stores/useModalStore";
import { useProfileStore } from "@/stores/useProfileStore";
import { useChatSearch } from "@/hooks/chat/useChatSearch";
import { useChatScroll } from "@/hooks/chat/useChatScroll";
import { useMessageEdit } from "@/hooks/chat/useMessageEdit";
import { ChatMessage, ChatDMMessage, ReplyPreview, TypingBar, MentionBox, mentionize, AttachmentBlock, SystemMessage, EmojiPicker } from "@/components/chat";
import type { SystemMessageData } from "@/components/chat";
import { useDropZone } from "@/hooks/chat/useDropZone";
import { DropOverlay } from "@/components/DropOverlay";
import { MAX_FILE_MB } from "@/lib/chat-types";
import { SLOW_MODE_OPTIONS, formatSlowMode } from "@/lib/slow-mode";

type Props = {
  dmConversations: DMConversation[];
  dmMessages: DMMessage[];
  dmInput: string;
  setDmInput: (v: string) => void;
  handleDMSend: () => void;
  onlineMembers: PresenceUser[];
  currentChannel?: Channel;
  serverName?: string;
  channelMessages: Message[];
  systemMessages?: SystemMessageData[];
  input: string;
  setInput: (v: string) => void;
  handleSend: () => void;
  onEditMessage: (id: string, content: string) => void;
  onDeleteMessage: (id: string) => void;
  onEditDM: (id: string, content: string) => void;
  onDeleteDM: (id: string) => void;
  onInvite: () => void;
  onShowBookmarks: () => void;
  reactions: ReactionMap;
  onToggleReaction: (id: string, emoji: string) => void;
  dmReactions: ReactionMap;
  onToggleDMReaction: (id: string, emoji: string) => void;
  replyTo: ReplyTarget | null;
  setReplyTo: (r: ReplyTarget | null) => void;
  dmReplyTo: ReplyTarget | null;
  setDmReplyTo: (r: ReplyTarget | null) => void;
  pendingFile: PendingFile | null;
  uploading: boolean;
  onAttachFile: (f: File) => void;
  onClearFile: () => void;
  pendingDmFile: PendingFile | null;
  uploadingDm: boolean;
  onAttachDmFile: (f: File) => void;
  onClearDmFile: () => void;
  typingChannel: TypingUser[];
  typingDM: TypingUser[];
  onBlurChannel: () => void;
  onBlurDM: () => void;
  mentionCandidates: { id: string; username: string; avatar?: string }[];
  dmMentionCandidates: { id: string; username: string; avatar?: string }[];
  onViewProfile: (id: string) => void;
  hasMore: boolean;
  loadingOlder: boolean;
  loadingMessages?: boolean;
  onLoadOlder: () => Promise<number>;
  dmHasMore: boolean;
  dmLoadingOlder: boolean;
  onLoadOlderDM: () => Promise<number>;
  pinnedIds: Set<string>;
  canPinMsg: (userId?: string | null) => boolean;
  onTogglePin: (id: string) => void;
  isOwner: boolean;
  canModerateMessages?: boolean;
  onSetSlowMode?: (channelId: string, seconds: number) => void;
  polls: Poll[];
  onToggleVote: (pollId: string, optionId: string) => void;
  onDeletePoll: (pollId: string) => void;
};

export default function ChatArea(props: Props) {
  const {
    dmConversations, dmMessages, dmInput, setDmInput, handleDMSend, onlineMembers,
    currentChannel, serverName, channelMessages, systemMessages = [], input, setInput, handleSend,
    onEditMessage, onDeleteMessage, onEditDM, onDeleteDM, onInvite, onShowBookmarks,
    reactions, onToggleReaction, dmReactions, onToggleDMReaction,
    replyTo, setReplyTo, dmReplyTo, setDmReplyTo,
    pendingFile, uploading, onAttachFile, onClearFile,
    pendingDmFile, uploadingDm, onAttachDmFile, onClearDmFile,
    typingChannel, typingDM, onBlurChannel, onBlurDM,
    mentionCandidates, dmMentionCandidates, onViewProfile,
    hasMore, loadingOlder, loadingMessages = false, onLoadOlder, dmHasMore, dmLoadingOlder, onLoadOlderDM,
    pinnedIds, canPinMsg, onTogglePin, isOwner, canModerateMessages, onSetSlowMode,
    polls, onToggleVote, onDeletePoll,
  } = props;

  const { viewMode, setShowMobileSidebar, selectedDM, selectedChannel } = useAppStore();
  const { username, avatar: userAvatar, status } = useProfileStore();
  const userId = useProfileStore((s) => s.user?.id);
  const dmOther = dmConversations.find((d) => d.id === selectedDM)?.otherUser;

  const [pickFor, setPickFor] = useState<string | null>(null);
  const [composerEmoji, setComposerEmoji] = useState(false);
  useEffect(() => { setComposerEmoji(false); }, [viewMode, selectedChannel, selectedDM]);
  const [cmdIdx, setCmdIdx] = useState(0);
  const slashSuggestions = useMemo(() => getCommandSuggestions(input), [input]);
  const showSlashMenu = input.startsWith("/") && slashSuggestions.length > 0;

  const channelSearch = useChatSearch({ messages: channelMessages, selectedDM, selectedChannel, viewMode });
  const dmSearch = useChatSearch({ messages: dmMessages, selectedDM, selectedChannel, viewMode });
  const search = viewMode === "dm" ? dmSearch : channelSearch;

  const channelScroll = useChatScroll({ messages: channelMessages, hasMore, loadingOlder, onLoadOlder, selectedKey: selectedChannel || "" });
  const dmScroll = useChatScroll({ messages: dmMessages, hasMore: dmHasMore, loadingOlder: dmLoadingOlder, onLoadOlder: onLoadOlderDM, selectedKey: selectedDM || "" });
  const scroll = viewMode === "dm" ? dmScroll : channelScroll;

  const { toggle: toggleBookmark, isBookmarked } = useBookmarks();

  const channelEdit = useMessageEdit();
  const dmEdit = useMessageEdit();
  const edit = viewMode === "dm" ? dmEdit : channelEdit;

  const dropHandler = useCallback((files: File[]) => {
    const f = files[0];
    if (!f) return;
    if (viewMode === "dm") onAttachDmFile(f);
    else onAttachFile(f);
  }, [viewMode, onAttachFile, onAttachDmFile]);

  const dropZone = useDropZone({
    onDrop: dropHandler,
    maxSize: MAX_FILE_MB * 1024 * 1024,
  });

  const { status: voiceStatus } = useVoice();
  const inVoiceView = viewMode === "server" && currentChannel?.type === "voice";
  const voiceActiveId = voiceStatus.joined && voiceStatus.channelId ? voiceStatus.channelId : null;
  const vcChannelId = inVoiceView ? selectedChannel : (voiceActiveId || selectedChannel);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dmFileInputRef = useRef<HTMLInputElement>(null);
  const channelInputRef = useRef<HTMLInputElement>(null);
  const dmInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!search.activeMatchId) return;
    const t = setTimeout(() => scroll.scrollToMsg(search.activeMatchId), 50);
    return () => clearTimeout(t);
  }, [search.activeMatchId]);

  const pendingPreview = useCallback((pending: PendingFile | null, isUploading: boolean, clear: () => void) => {
    if (isUploading) {
      return (
        <div className="mb-2 flex items-center gap-2 text-xs text-zinc-400">
          <Loader2 className="w-4 h-4 animate-spin" /> Enviando arquivo...
        </div>
      );
    }
    if (!pending) return null;
    const isImage = (pending.type || "").startsWith("image/");
    return (
      <div className="mb-2 flex items-center gap-2 bg-surface rounded-lg p-2 w-fit max-w-full">
        {isImage ? (
          <img src={pending.url} alt={pending.name} className="h-14 w-14 rounded object-cover" />
        ) : (
          <AttachmentBlock url={pending.url} name={pending.name} type={pending.type} />
        )}
        <span className="text-xs text-zinc-300 truncate max-w-48">{pending.name}</span>
        <button onClick={clear} className="p-1 hover:bg-surface-hover rounded shrink-0" title="Remover anexo"><X className="w-4 h-4 text-zinc-400" /></button>
      </div>
    );
  }, []);

  const searchBox = useCallback((placeholder: string) => (
    <div className="relative hidden md:block">
      <Search className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-zinc-400" />
      <input
        value={search.search}
        onChange={(e) => search.runSearch(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") search.stepMatch(e.shiftKey ? -1 : 1); if (e.key === "Escape") search.runSearch(""); }}
        placeholder={placeholder}
        className="bg-surface rounded pl-7 pr-14 py-1 text-sm w-44 focus:outline-none focus:ring-1 focus:ring-accent placeholder:text-zinc-400 text-foreground"
      />
      {search.q && (
        <span className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 text-[11px] text-zinc-400">
          {search.matchIds.length > 0 ? `${(search.matchIdx % search.matchIds.length) + 1}/${search.matchIds.length}` : "0"}
          <button onClick={() => search.stepMatch(-1)} className="p-0.5 hover:bg-surface-hover rounded" title="Anterior (Shift+Enter)"><ChevronUp className="w-3.5 h-3.5" /></button>
          <button onClick={() => search.stepMatch(1)} className="p-0.5 hover:bg-surface-hover rounded" title="Próximo (Enter)"><ChevronDown className="w-3.5 h-3.5" /></button>
          <button onClick={() => search.runSearch("")} className="p-0.5 hover:bg-surface-hover rounded" title="Limpar (Esc)"><X className="w-3.5 h-3.5" /></button>
        </span>
      )}
    </div>
  ), [search.q, search.matchIds, search.matchIdx, search.runSearch, search.stepMatch]);

  const feed = useMemo(() => [
    ...channelMessages.map((msg) => ({ kind: "msg" as const, at: msg.created_at || "", msg })),
    ...polls.map((poll) => ({ kind: "poll" as const, at: poll.created_at, poll })),
    // "at" é ISO; antes usava o horário formatado ("14:30"), que sempre ordenava antes das datas ISO
    ...systemMessages.map((sys) => ({ kind: "system" as const, at: sys.at || "", sys })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)), [channelMessages, polls, systemMessages]);

  const renderPoll = useCallback((poll: Poll) => {
    const total = poll.totalVotes;
    const time = new Date(poll.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    return (
      <div key={`poll-${poll.id}`} id={`poll-${poll.id}`} className="my-1 ml-14 mr-2 max-w-md rounded-lg bg-surface p-2.5 scroll-mt-20">
        <div className="text-[14px] font-medium text-foreground break-words">{poll.question}</div>
        <div className="mt-1.5">
          {poll.options.map((o) => {
            const pct = total > 0 ? Math.round((o.votes / total) * 100) : 0;
            return (
              <div key={o.id}>
                <button
                  onClick={() => onToggleVote(poll.id, o.id)}
                  className="w-full flex items-center gap-2 py-1 text-left group/opt"
                >
                  <span className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${o.mine ? "bg-accent border-accent" : "border-zinc-500 group-hover/opt:border-zinc-300"}`}>
                    {o.mine && <Check className="w-3 h-3 text-white" />}
                  </span>
                  <span className="flex-1 truncate text-[13px] text-foreground">{o.label}</span>
                  <span className="flex items-center shrink-0">
                    <span className="flex -space-x-1.5">
                      {o.voters.slice(0, 3).map((v) => (
                        <Avatar key={v.id} src={v.avatar} name={v.username} className="w-4 h-4 rounded-full border border-surface text-[8px]" />
                      ))}
                    </span>
                    <span className="ml-1 text-[11px] text-zinc-400 font-semibold w-4 text-right">{o.votes}</span>
                  </span>
                </button>
                <div className="ml-6 h-1 rounded-full bg-input-bg overflow-hidden">
                  <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex items-center gap-2">
          <span className="text-[11px] text-zinc-400">{total} voto{total === 1 ? "" : "s"}</span>
          <span className="ml-auto text-[10px] text-zinc-600">{time}</span>
          {(poll.user_id === userId || isOwner) && (
            <button onClick={() => onDeletePoll(poll.id)} className="text-[10px] text-zinc-600 hover:text-red-400 hover:underline">apagar</button>
          )}
        </div>
      </div>
    );
  }, [polls, userId, isOwner, onToggleVote, onDeletePoll]);

  return (
    <div
      className="flex-1 flex flex-col bg-background min-w-0 relative"
      onDragOver={dropZone.onDragOver}
      onDragEnter={dropZone.onDragEnter}
      onDragLeave={dropZone.onDragLeave}
      onDrop={dropZone.onDrop}
    >
      <DropOverlay visible={dropZone.dragging} />
      {viewMode === "dm" ? (
        <>
          <div className="h-12 flex items-center px-4 gap-3 border-b border-border-strong shadow-sm shrink-0">
            <button onClick={() => setShowMobileSidebar(true)} className="lg:hidden p-2 -ml-2 bg-surface hover:bg-surface-active rounded-lg"><Menu className="w-5 h-5" /></button>
            {selectedDM ? (
              <>
                <Avatar src={dmOther?.avatar} name={dmOther?.username} className="w-8 h-8 rounded-full bg-accent text-sm" />
                <span className="font-bold">{dmOther?.username || "DM"}</span>
                <span className={`w-2 h-2 rounded-full ${onlineMembers.some((m) => m.id === dmOther?.id) ? "bg-success" : "bg-zinc-500"}`} />
              </>
            ) : (
              <span className="font-bold text-zinc-400">Selecione uma conversa</span>
            )}
            <div className="ml-auto flex items-center gap-3 text-zinc-400">
              <span title="Chamada de voz (em breve)"><Phone className="w-5 h-5 cursor-not-allowed opacity-50" /></span><span title="Chamada de vídeo (em breve)"><Video className="w-5 h-5 cursor-not-allowed opacity-50" /></span>
              {searchBox("Buscar na DM")}
            </div>
          </div>
          <div
            ref={dmScroll.listRef}
            onScroll={(e) => dmScroll.trackScroll(e.currentTarget)}
            className="flex-1 overflow-y-auto p-4 space-y-1 relative"
          >
            {dmLoadingOlder && <p className="text-center text-xs text-zinc-400 py-2">Carregando mais...</p>}
            {!selectedDM ? (
              <div className="h-full flex flex-col items-center justify-center text-zinc-400 gap-4">
                <div className="w-20 h-20 rounded-full bg-surface-active flex items-center justify-center">
                  <Send className="w-8 h-8 text-zinc-400" />
                </div>
                <div className="text-center">
                  <p className="text-lg font-bold text-zinc-300">Selecione uma conversa</p>
                  <p className="text-sm text-zinc-400 mt-1">Escolha uma DM ou inicie uma nova</p>
                </div>
              </div>
            ) : dmMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-zinc-400 gap-4">
                <Avatar src={dmOther?.avatar} name={dmOther?.username} className="w-20 h-20 rounded-full text-3xl" />
                <div className="text-center">
                  <p className="text-lg font-bold text-zinc-300">{dmOther?.username}</p>
                  <p className="text-sm text-zinc-400 mt-1">Início da conversa</p>
                </div>
              </div>
            ) : (
              dmMessages.map((m) => (
                <ChatDMMessage
                  key={m.id}
                  msg={m}
                  userId={userId}
                  userAvatar={userAvatar || undefined}
                  selectedDM={selectedDM}
                  dmConversations={dmConversations}
                  dmReactions={dmReactions}
                  editingId={dmEdit.editingId}
                  pickFor={pickFor}
                  searchQuery={search.q}
                  highlight={search.highlight}
                  onEdit={onEditDM}
                  onDelete={onDeleteDM}
                  onReply={setDmReplyTo}
                  onToggleReaction={onToggleDMReaction}
                  onViewProfile={onViewProfile}
                  scrollToMsg={dmScroll.scrollToMsg}
                  EditBox={dmEdit.EditBox}
                  setPickFor={setPickFor}
                />
              ))
            )}
            {dmScroll.showJumpToBottom && (
              <button
                onClick={dmScroll.jumpToBottom}
                className="sticky bottom-2 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-4 py-2 rounded-full bg-accent hover:bg-accent-hover text-white text-sm font-medium shadow-lg transition-all animate-in fade-in slide-in-from-bottom-2"
              >
                <ArrowDown className="w-4 h-4" />
                Voltar ao final
              </button>
            )}
          </div>
          {selectedDM && (
            <div className="px-4 pt-1 shrink-0">
              <TypingBar users={typingDM} />
            </div>
          )}
          {selectedDM && (
            <div className="p-4 pt-1 shrink-0">
              <ReplyPreview target={dmReplyTo} clear={() => setDmReplyTo(null)} />
              {pendingPreview(pendingDmFile, uploadingDm, onClearDmFile)}
              <MentionBox value={dmInput} candidates={dmMentionCandidates} apply={setDmInput} focusRef={dmInputRef} userId={userId} />
              {composerEmoji && (
                <div className="mb-1">
                  <EmojiPicker messageId="composer" toggle={(_, e) => { setDmInput(dmInput + e); setTimeout(() => dmInputRef.current?.focus(), 0); }} onClose={() => setComposerEmoji(false)} />
                </div>
              )}
              <input ref={dmFileInputRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onAttachDmFile(f); e.target.value = ""; }} />
              <div className="bg-surface rounded-lg flex items-center gap-2 px-3 py-2">
                <button onClick={() => dmFileInputRef.current?.click()} className="w-7 h-7 rounded-full bg-zinc-500 flex items-center justify-center hover:bg-zinc-400 shrink-0" title="Anexar arquivo"><Plus className="w-4 h-4 text-[#383A40]" /></button>
                <input ref={dmInputRef} maxLength={MAX_MESSAGE_CHARS} value={dmInput} onChange={(e) => setDmInput(e.target.value)} onBlur={onBlurDM} onKeyDown={(e) => e.key === "Enter" && handleDMSend()} placeholder={`Mensagem para @${dmOther?.username || ""}`} className="flex-1 bg-transparent outline-none placeholder:text-zinc-400 text-[15px] min-w-0" />
                <button onClick={() => setComposerEmoji((v) => !v)} title="Emoji" className={`shrink-0 ${composerEmoji ? "text-yellow-300" : "text-zinc-400 hover:text-yellow-300"}`}><Smile className="w-5 h-5" /></button>
                <button onClick={handleDMSend} className="bg-accent hover:bg-accent-hover text-white p-1.5 rounded-full"><Send className="w-4 h-4" /></button>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="h-12 flex items-center px-4 gap-3 border-b border-border-strong shadow-sm shrink-0">
            <button onClick={() => setShowMobileSidebar(true)} className="lg:hidden p-2 -ml-2 bg-surface hover:bg-surface-active rounded-lg"><Menu className="w-5 h-5" /></button>
            {inVoiceView ? <Volume2 className="w-5 h-5 text-zinc-400" /> : <Hash className="w-5 h-5 text-zinc-400" />}<span className="font-bold">{currentChannel?.name}</span>
            <span className="w-px h-6 bg-border mx-2" />
            <span className="text-sm text-zinc-400 truncate hidden sm:block">{inVoiceView ? "Canal de voz" : "Canal de texto"}{currentChannel?.slow_mode_seconds ? ` • Slow mode: ${formatSlowMode(currentChannel.slow_mode_seconds)}` : ""}</span>
            {onSetSlowMode && currentChannel?.type === "text" && (
              <label className="hidden md:flex items-center gap-1 text-zinc-400 hover:text-foreground" title="Slow mode do canal">
                <Timer className="w-4 h-4" />
                <select
                  aria-label="Slow mode do canal"
                  value={currentChannel.slow_mode_seconds || 0}
                  onChange={(e) => onSetSlowMode(currentChannel.id, Number(e.target.value))}
                  className="bg-transparent text-xs outline-none cursor-pointer"
                >
                  {SLOW_MODE_OPTIONS.map((v) => <option key={v} value={v} className="bg-surface text-foreground">{formatSlowMode(v)}</option>)}
                </select>
              </label>
            )}
              <div className="ml-auto flex items-center gap-2 sm:gap-4 text-zinc-400">
                <span title="Chamada de voz (em breve)"><Phone className="w-5 h-5 hidden md:block cursor-not-allowed opacity-50" /></span><span title="Chamada de vídeo (em breve)"><Video className="w-5 h-5 hidden md:block cursor-not-allowed opacity-50" /></span><button onClick={() => useModalStore.getState().openModal("showPinsModal")} title="Ver fixados"><Pin className="w-5 h-5 hidden md:block hover:text-foreground" /></button><button onClick={onShowBookmarks} title="Mensagens favoritas"><Bookmark className="w-5 h-5 hidden md:block hover:text-foreground" /></button><button onClick={onInvite} title="Convidar amigos"><UserPlus className="w-5 h-5 hover:text-foreground" /></button>
                {searchBox("Buscar")}
              </div>
          </div>
          <div
            ref={channelScroll.listRef}
            onScroll={(e) => channelScroll.trackScroll(e.currentTarget)}
            className={inVoiceView ? "flex-1 min-h-0 flex flex-col relative" : "flex-1 overflow-y-auto p-4 space-y-1 flex flex-col relative"}
          >
            {loadingOlder && <p className="text-center text-xs text-zinc-400 py-2">Carregando mais...</p>}
            {loadingMessages && !inVoiceView && <MessageSkeleton count={6} />}
            {(inVoiceView || voiceActiveId) ? (
              <div className={inVoiceView ? "contents" : "hidden"}>
                <VoiceChannel
                  channelId={vcChannelId}
                  username={username}
                  status={status}
                  channelName={inVoiceView ? currentChannel?.name : undefined}
                  serverName={inVoiceView ? serverName : undefined}
                  avatar={userAvatar || undefined}
                />
              </div>
            ) : (
              <>
                <div className="py-12 border-b border-border mb-4 text-center">
                  <div className="w-20 h-20 rounded-full bg-surface-active flex items-center justify-center mx-auto mb-4">
                    <Hash className="w-10 h-10 text-zinc-300" />
                  </div>
                  <h1 className="text-3xl font-bold">Bem-vindo(a) ao #{currentChannel?.name}!</h1>
                  <p className="text-zinc-400 mt-2 max-w-md mx-auto">Este é o início do canal <strong>#{currentChannel?.name}</strong>. Envie uma mensagem para começar a conversa!</p>
                  {channelMessages.length === 0 && (
                    <div className="mt-6 flex items-center justify-center gap-4 text-zinc-400">
                      <div className="flex items-center gap-1.5 text-sm"><span className="text-lg">😀</span> Reações</div>
                      <div className="w-px h-4 bg-zinc-600" />
                      <div className="flex items-center gap-1.5 text-sm"><span className="text-lg">📎</span> Anexos</div>
                      <div className="w-px h-4 bg-zinc-600" />
                      <div className="flex items-center gap-1.5 text-sm"><span className="text-lg">📊</span> Enquetes</div>
                    </div>
                  )}
                </div>
                {feed.map((item, idx) => {
                  const prev = idx > 0 ? feed[idx - 1] : null;
                  // Agrupa mensagens seguidas do mesmo autor em até 7 min (como o Discord).
                  // Webhooks com nomes diferentes não se agrupam (user_id nulo).
                  const isGrouped = item.kind === "msg" && prev?.kind === "msg" && !!item.msg.user_id
                    && prev.msg.user_id === item.msg.user_id
                    && !item.msg.reply_to
                    && Math.abs(new Date(item.msg.created_at || 0).getTime() - new Date(prev.msg.created_at || 0).getTime()) < 7 * 60 * 1000;
                  return item.kind === "poll" ? renderPoll(item.poll) :
                    item.kind === "system" ? <SystemMessage key={`sys-${item.sys.id}`} data={item.sys} /> : (
                    <ChatMessage
                      key={item.msg.id}
                      msg={item.msg}
                      grouped={isGrouped}
                      userId={userId}
                      isOwner={isOwner}
                      canModerateMessages={canModerateMessages}
                      pinnedIds={pinnedIds}
                      reactions={reactions}
                      editingId={channelEdit.editingId}
                      pickFor={pickFor}
                      searchQuery={search.q}
                      highlight={search.highlight}
                      mentionize={mentionize}
                      canPinMsg={canPinMsg}
                      onEdit={channelEdit.startEdit}
                      onDelete={onDeleteMessage}
                      onReply={setReplyTo}
                      onToggleReaction={onToggleReaction}
                      onTogglePin={onTogglePin}
                      onBookmark={(id) => { const msg = channelMessages.find((m) => m.id === id); if (msg) toggleBookmark({ id: msg.id, content: msg.content, user: msg.user, channelId: selectedChannel, serverId: currentChannel?.server_id }, currentChannel?.name || ""); }}
                      isBookmarked={isBookmarked(item.msg.id)}
                      onViewProfile={onViewProfile}
                      scrollToMsg={channelScroll.scrollToMsg}
                      EditBox={channelEdit.EditBox}
                      setPickFor={setPickFor}
                    />
                  );
                })}
              </>
            )}
            {channelScroll.showJumpToBottom && (
              <button
                onClick={channelScroll.jumpToBottom}
                className="sticky bottom-2 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-4 py-2 rounded-full bg-accent hover:bg-accent-hover text-white text-sm font-medium shadow-lg transition-all animate-in fade-in slide-in-from-bottom-2"
              >
                <ArrowDown className="w-4 h-4" />
                Voltar ao final
              </button>
            )}
          </div>
          {currentChannel?.type === "text" && (
            <div className="px-4 pt-1 shrink-0">
              <TypingBar users={typingChannel} />
            </div>
          )}
          {currentChannel?.type === "text" && (
            <div className="p-4 pt-1 shrink-0">
              <ReplyPreview target={replyTo} clear={() => setReplyTo(null)} />
              {pendingPreview(pendingFile, uploading, onClearFile)}
              <MentionBox value={input} candidates={mentionCandidates} apply={setInput} focusRef={channelInputRef} userId={userId} />
              {showSlashMenu && (
                <div className="bg-surface border border-input-bg rounded-lg shadow-xl mb-1 overflow-hidden max-h-60 overflow-y-auto">
                  {slashSuggestions.map((cmd, i) => (
                    <button key={cmd.name} onMouseDown={(e) => { e.preventDefault(); setInput(`/${cmd.name} `); setCmdIdx(0); }} className={`w-full text-left px-3 py-2 flex items-center gap-3 text-sm transition-colors ${i === cmdIdx ? "bg-accent text-white" : "text-zinc-300 hover:bg-surface-hover"}`}>
                      <span className="font-mono font-bold text-xs w-16 shrink-0">/{cmd.name}</span>
                      <span className={`text-xs ${i === cmdIdx ? "text-white/70" : "text-zinc-400"}`}>{cmd.description}</span>
                    </button>
                  ))}
                </div>
              )}
              {composerEmoji && (
                <div className="mb-1">
                  <EmojiPicker messageId="composer" toggle={(_, e) => { setInput(input + e); setTimeout(() => channelInputRef.current?.focus(), 0); }} onClose={() => setComposerEmoji(false)} />
                </div>
              )}
              <input ref={fileInputRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onAttachFile(f); e.target.value = ""; }} />
              <div className="bg-surface rounded-lg flex items-center gap-2 px-3 py-2">
                <button onClick={() => fileInputRef.current?.click()} className="w-7 h-7 rounded-full bg-zinc-500 flex items-center justify-center hover:bg-zinc-400 shrink-0" title="Anexar arquivo"><Plus className="w-4 h-4 text-[#383A40]" /></button>
                <button onClick={() => useModalStore.getState().openModal("showPollModal")} className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-zinc-500 shrink-0 text-zinc-400 hover:text-[#383A40]" title="Criar enquete"><BarChart3 className="w-4 h-4" /></button>
                <input ref={channelInputRef} maxLength={MAX_MESSAGE_CHARS} value={input} onChange={(e) => { setInput(e.target.value); setCmdIdx(0); }} onBlur={onBlurChannel} onKeyDown={(e) => {
                  if (showSlashMenu) {
                    if (e.key === "ArrowDown") { e.preventDefault(); setCmdIdx((i) => (i + 1) % slashSuggestions.length); return; }
                    if (e.key === "ArrowUp") { e.preventDefault(); setCmdIdx((i) => (i - 1 + slashSuggestions.length) % slashSuggestions.length); return; }
                    if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
                      const cmd = slashSuggestions[cmdIdx];
                      if (cmd) { e.preventDefault(); setInput(`/${cmd.name} `); setCmdIdx(0); return; }
                    }
                    if (e.key === "Escape") { setCmdIdx(0); return; }
                  }
                  if (e.key === "Enter" && !e.shiftKey) handleSend();
                }} placeholder={`Conversar em #${currentChannel?.name}`} className="flex-1 bg-transparent outline-none placeholder:text-zinc-400 text-[15px] min-w-0" />
                <div className="flex items-center gap-2 text-zinc-400 shrink-0">
                  <button onClick={() => setComposerEmoji((v) => !v)} title="Emoji" className={composerEmoji ? "text-yellow-300" : "hover:text-yellow-300"}><Smile className="w-5 h-5" /></button>
                  <button onClick={handleSend} className="bg-accent hover:bg-accent-hover text-white p-1.5 rounded-full transition-colors"><Send className="w-4 h-4" /></button>
                </div>
              </div>
              <p className="text-xs text-zinc-400 mt-2 hidden md:block">Enter para enviar • <span className="font-mono">/</span> para comandos • <span className="font-mono">**negrito**</span> <span className="font-mono">*itálico*</span> <span className="font-mono">||spoiler||</span> • Ctrl+K busca global</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
