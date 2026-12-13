"use client";
import { imageFileError } from "@/lib/upload";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Menu, Users, Bell, X } from "lucide-react";
import { createClient } from "@/lib/supabase";
import { APP_VERSION } from "@/lib/version";
import MembersSidebar from "@/components/MembersSidebar";
import ServerRail from "@/components/ServerRail";
import ChannelSidebar from "@/components/ChannelSidebar";
import ChatArea from "@/components/ChatArea";
import UsernameModal from "@/components/modals/UsernameModal";
import ServerModal from "@/components/modals/ServerModal";
import NewDMModal from "@/components/modals/NewDMModal";
import ChannelModal from "@/components/modals/ChannelModal";
import JoinModal from "@/components/modals/JoinModal";
import MembersModal from "@/components/modals/MembersModal";
import PinsModal from "@/components/modals/PinsModal";
import PollModal from "@/components/modals/PollModal";
import RolesModal from "@/components/modals/RolesModal";
import WebhooksModal from "@/components/modals/WebhooksModal";
import { BookmarksModal } from "@/components/modals/BookmarksModal";
import { useBookmarks } from "@/components/modals/BookmarksModal";
import ProfileCard from "@/components/ProfileCard";
import { useInvites } from "@/hooks/useInvites";
import { useFriends } from "@/hooks/useFriends";
import { useActiveNow } from "@/hooks/useActiveNow";
import { useServerManager } from "@/hooks/useServerManager";
import { useRoles } from "@/hooks/useRoles";
import Toaster from "@/components/Toaster";
import SettingsModal, { useSettings } from "@/components/modals/SettingsModal";
import GlobalSearch from "@/components/modals/GlobalSearch";
import type { SystemMessageData } from "@/components/chat";
import { toast as uiToast } from "@/lib/ui";
import { VoiceProvider } from "@/context/VoiceContext";
import { ImageLightbox } from "@/components/ImageLightbox";
import { useRouter } from "next/navigation";
import { usePresence } from "@/hooks/usePresence";
import { useServers } from "@/hooks/useServers";
import { useChannelMessages } from "@/hooks/useChannelMessages";
import { useDMs } from "@/hooks/useDMs";
import { useServerActions } from "@/hooks/useServerActions";
import { useTyping } from "@/hooks/useTyping";
import { useNotify } from "@/hooks/useNotify";
import { useChannelUnread } from "@/hooks/useChannelUnread";
import { usePins } from "@/hooks/usePins";
import { usePolls } from "@/hooks/usePolls";
import { useAppStore } from "@/stores/useAppStore";
import { useModalStore } from "@/stores/useModalStore";
import { useProfileStore } from "@/stores/useProfileStore";

export default function DiscordClone() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();

  // Stores
  const { viewMode, setViewMode, servers, selectedServer, setSelectedServer, selectedChannel, setSelectedChannel, selectedDM, setSelectedDM, showMobileSidebar, setShowMobileSidebar, showMobileMembers, setShowMobileMembers, connected } = useAppStore();
  const { showCreateServerModal, showCreateChannelModal, showNewDMModal, showJoinModal, joinCode, setJoinCode, joining, setJoining, showUsernameModal, viewProfile, setViewProfile, showMembersModal, showRolesModal, showWebhooksModal, showPinsModal, showPollModal, closeModal } = useModalStore();
  const { user, username, setUsername, avatar, setAvatar, avatarFile, setAvatarFile, avatarRemoved, setAvatarRemoved, bio, setBio, statusText, setStatusText, status, setStatus } = useProfileStore();

  // Hooks
  const { servers: hookServers, selectedServer: hookSelectedServer, setSelectedServer: hookSetSelectedServer, selectedChannel: hookSelectedChannel, setSelectedChannel: hookSetSelectedChannel, currentServer, currentChannel, loading, connected: hookConnected, reload } = useServers(supabase, user);

  const roles = useRoles(supabase, currentServer?.id);
  // Estrito: servidor sem dono NÃO dá poderes de dono a todo mundo
  const isOwner = !!currentServer?.owner_id && currentServer.owner_id === user?.id;
  const myId = user?.id || "";
  const canKickMembers = isOwner || roles.hasPermission(myId, "kick");
  const canBanMembers = isOwner || roles.hasPermission(myId, "ban");
  const [systemMessages, setSystemMessages] = useState<SystemMessageData[]>([]);
  const canModerate = isOwner || roles.hasPermission(myId, "manage_messages");
  // Dono/moderadores ignoram slow mode (o trigger no banco também os isenta)
  const { channelMessages, input, setInput, handleSend, editMessage, deleteMessage, reactions, toggleReaction, replyTo, setReplyTo, pendingFile, setPendingFile, uploading, attachFile, hasMore, loadingOlder, loadOlder, loadingMessages } = useChannelMessages(supabase, user, username, selectedChannel, currentServer?.id, avatar, canModerate ? 0 : currentChannel?.slow_mode_seconds || 0);
  const chTyping = useTyping(supabase, user, username, selectedChannel ? `ch-${selectedChannel}` : null);

  const sendChannel = () => { chTyping.notifyStop(); handleSend(); };
  const typeChannel = (v: string) => { setInput(v); if (v) chTyping.notifyTyping(); else chTyping.notifyStop(); };
  const { redeemInvite } = useInvites(supabase, user);

  const joinVoiceChannel = (serverId: string, channelId: string) => {
    setViewMode("server");
    setSelectedServer(serverId);
    setSelectedChannel(channelId);
    setShowMobileSidebar(false);
  };
  const friends = useFriends(supabase, user);
  const { active } = useActiveNow(supabase, user, friends.friends.map((f) => f.user_id));
  const serverMgr = useServerManager(supabase, currentServer?.id, currentServer?.owner_id);
  const { pins, pinnedIds, canPin, togglePin: rawTogglePin } = usePins(supabase, user, selectedChannel, canModerate);
  const togglePin = useCallback((msgId: string) => {
    const isPinned = pinnedIds.has(msgId);
    rawTogglePin(msgId);
    const msg = channelMessages.find((m) => m.id === msgId);
    if (msg) {
      setSystemMessages((prev) => [...prev, {
        id: `pin-${msgId}-${Date.now()}`,
        type: "pin",
        username: username || "Usuário",
        target: isPinned ? `desfixou a mensagem de ${msg.user}` : `fixou a mensagem de ${msg.user}`,
        timestamp: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
        at: new Date().toISOString(),
      }]);
    }
  }, [pinnedIds, rawTogglePin, channelMessages, username]);
  const { polls, createPoll, toggleVote, deletePoll } = usePolls(supabase, user, username, selectedChannel);

  // Pular para uma mensagem (fixados, busca global, favoritos): carrega histórico
  // do canal ATUAL até achar. Antes a busca global chamava loadOlder do canal
  // anterior (closure antiga) 5x de uma vez e nunca encontrava a mensagem.
  const [pendingJump, setPendingJump] = useState<string | null>(null);
  const jumpAttempts = useRef(0);
  const jumpToMessage = (id: string) => {
    closeModal("showPinsModal");
    jumpAttempts.current = 0;
    setPendingJump(id);
  };
  useEffect(() => {
    if (!pendingJump) return;
    const el = document.getElementById(`msg-${pendingJump}`);
    if (el) {
      const t = setTimeout(() => {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("msg-flash");
        setTimeout(() => el.classList.remove("msg-flash"), 1600);
      }, 80);
      setPendingJump(null);
      return () => clearTimeout(t);
    }
    if (loadingMessages || loadingOlder) return;
    if (!hasMore || jumpAttempts.current >= 10) {
      uiToast("Mensagem não encontrada no histórico carregado", "info");
      setPendingJump(null);
      return;
    }
    jumpAttempts.current += 1;
    loadOlder();
  }, [pendingJump, channelMessages, loadingMessages, loadingOlder, hasMore]); // eslint-disable-line react-hooks/exhaustive-deps

  const pendingServer = useRef<string | null>(null);
  const {
    newChannelName, setNewChannelName, newChannelType, setNewChannelType,
    newChannelIcon, setNewChannelIcon, newChannelImage, setNewChannelImage,
    newChannelPreview, setNewChannelPreview, creatingChannel,
    newChannelSlowMode, setNewChannelSlowMode, setChannelSlowMode,
    newServerName, setNewServerName, newServerIcon, setNewServerIcon,
    newServerImage, setNewServerImage, newServerPreview, setNewServerPreview,
    creatingServer, editingServer,
    openCreateServer, openEditServer, handleServerSave,
    deleteServer, leaveServer, deleteChannel, createChannel, handleCreateChannel,
  } = useServerActions(
    supabase, user?.id, servers, currentServer, selectedChannel, hookSetSelectedServer, hookSetSelectedChannel,
    // Respeita o valor: antes sempre ABRIA o modal (inclusive ao tentar fechar após salvar)
    (v) => useModalStore.getState()[v ? "openModal" : "closeModal"]("showCreateServerModal"),
    (v) => useModalStore.getState()[v ? "openModal" : "closeModal"]("showCreateChannelModal"),
  );
  const { status: presenceStatus, onlineMembers, allProfiles } = usePresence(supabase, user, username, avatar);
  // Lista de membros/menções do servidor atual (antes mostrava TODOS os usuários do app).
  // Servidores legados abertos (sem membros) continuam com a lista global.
  const scopedToServer = viewMode === "server" && serverMgr.members.length > 0;
  const memberIds = useMemo(() => new Set(serverMgr.members.map((m) => m.user_id)), [serverMgr.members]);
  const sidebarOnline = scopedToServer ? onlineMembers.filter((m) => memberIds.has(m.id)) : onlineMembers;
  const sidebarProfiles = useMemo(
    () => scopedToServer
      ? serverMgr.members.map((m) => ({ id: m.user_id, username: m.username, avatar: m.avatar, status: "offline" as const }))
      : allProfiles,
    [scopedToServer, serverMgr.members, allProfiles],
  );
  const {
    dmConversations,
    dmMessages, dmInput, setDmInput, handleDMSend, editDMMessage, deleteDMMessage,
    dmReactions, toggleDMReaction, unread,
    dmReplyTo, setDmReplyTo,
    pendingDmFile, setPendingDmFile, uploadingDm, attachDmFile,
    dmHasMore, dmLoadingOlder, loadOlderDM,
    newDMUsername, setNewDMUsername, creatingDM, createDM, startDMWith,
  } = useDMs(supabase, user, username);
  const dmTyping = useTyping(supabase, user, username, selectedDM ? `dm-${selectedDM}` : null);

  const sendDM = () => { dmTyping.notifyStop(); handleDMSend(); };
  const typeDM = (v: string) => { setDmInput(v); if (v) dmTyping.notifyTyping(); else dmTyping.notifyStop(); };

  // Notificações (menções + DMs): toast clicável que navega
  const openToastRef = (ref: { kind: string; serverId?: string; channelId?: string; conversationId?: string } | null) => {
    if (!ref) return;
    if (ref.kind === "dm" && ref.conversationId) {
      setViewMode("dm");
      setSelectedDM(ref.conversationId);
    } else if (ref.kind === "channel" && ref.serverId && ref.channelId) {
      setViewMode("server");
      setSelectedServer(ref.serverId);
      setSelectedChannel(ref.channelId);
    }
  };

  const { toast, dismiss } = useNotify(supabase, user, openToastRef);

  // Clique no toast NATIVO do Windows (app em 2º plano)
  useEffect(() => {
    if (window.wellcord?.notify) {
      return window.wellcord.notify.onClick((ref) => openToastRef(ref));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const textChannelIds = useMemo(() => servers.flatMap((s) => s.channels.filter((c) => c.type === "text").map((c) => c.id)), [servers]);
  const { channelUnread } = useChannelUnread(supabase, user, selectedChannel, viewMode, textChannelIds);
  const [showSettings, setShowSettings] = useState(false);
  const { settings: settingsState, setSettings: setSettingsState } = useSettings();
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const { bookmarks: bookmarkEntries, remove: removeBookmark } = useBookmarks();
  const unreadByServer: Record<string, number> = {};
  for (const s of servers) {
    const total = s.channels.reduce((acc, c) => acc + (channelUnread[c.id] || 0), 0);
    if (total > 0) unreadByServer[s.id] = total;
  }

  const openToast = () => {
    openToastRef(toast);
    dismiss();
  };

  // Se veio do email com ?code=..., troca por sessão
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    if (code) {
      supabase.auth.exchangeCodeForSession(code).then(() => {
        window.history.replaceState({}, "", window.location.pathname);
        window.location.reload();
      });
    }
  }, []);

  // Auth: buscar usuário logado e carregar perfil
  useEffect(() => {
    supabase.auth.getUser().then(async ({ data: { user: u } }: any) => {
      if (!u) {
        router.push("/login");
        return;
      }
      useProfileStore.getState().setUser(u);
      const { data: profile } = await supabase.from("profiles").select("*").eq("id", u.id).single();
      if (profile?.username) useProfileStore.getState().setUsername(profile.username);
      else if (u.user_metadata?.username) useProfileStore.getState().setUsername(u.user_metadata.username);
      else useProfileStore.getState().setUsername(u.email?.split("@")[0] || "Você");
      if (profile?.avatar) useProfileStore.getState().setAvatar(profile.avatar);
      if (profile?.bio) useProfileStore.getState().setBio(profile.bio);
      if (profile?.status_text) useProfileStore.getState().setStatusText(profile.status_text);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event: string, session: any) => {
      if (event === "SIGNED_OUT" || !session) router.push("/login");
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  // Ctrl+K abre busca global
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        setShowGlobalSearch((v) => !v);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  // Convite via link (?server=ID): seleciona após a lista carregar
  useEffect(() => {
    const sid = pendingServer.current || new URLSearchParams(window.location.search).get("server");
    if (sid && servers.some((s) => s.id === sid)) {
      pendingServer.current = null;
      setViewMode("server");
      setSelectedServer(sid);
      const srv = servers.find((s) => s.id === sid);
      if (srv?.channels[0]) setSelectedChannel(srv.channels[0].id);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [servers]);

  const openInviteModal = () => {
    if (!currentServer) return;
    useModalStore.getState().openModal("showMembersModal");
  };

  const joinWithCode = async () => {
    if (!joinCode.trim()) return;
    setJoining(true);
    const sid = await redeemInvite(joinCode);
    setJoining(false);
    if (sid) {
      closeModal("showJoinModal");
      setJoinCode("");
      pendingServer.current = sid;
      setViewMode("server");
      reload();
    }
  };

  useEffect(() => { setShowMobileSidebar(false); }, [selectedChannel, selectedDM]);

  const [savingProfile, setSavingProfile] = useState(false);

  const openProfile = async (id: string) => {
    const { data } = await supabase.from("profiles").select("id, username, avatar, color, bio, status_text, created_at").eq("id", id).single();
    if (data) {
      setViewProfile({
        id: data.id,
        username: data.username,
        avatar: data.avatar || "😎",
        color: data.color || "var(--accent)",
        bio: data.bio || "",
        status_text: data.status_text || "",
        created_at: data.created_at,
      });
    }
  };

  const profileStatus = (id: string) =>
    onlineMembers.find((m) => m.id === id)?.status || "offline";

  const dmFromCard = async () => {
    if (!viewProfile) return;
    const id = viewProfile.id;
    setViewProfile(null);
    await startDMWith(id);
  };

  const saveProfile = async () => {
    if (!user) return;
    setSavingProfile(true);
    try {
      let avatarUrl: string | null = avatarRemoved ? "😎" : avatar;
      if (avatarFile) {
        const bad = imageFileError(avatarFile);
        if (bad) { uiToast(bad); return; }
        const safe = avatarFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${user.id}/${Date.now()}-${safe}`;
        const { error: upErr } = await supabase.storage.from("avatars").upload(path, avatarFile);
        if (upErr) throw upErr;
        const { data } = supabase.storage.from("avatars").getPublicUrl(path);
        avatarUrl = data.publicUrl;
      }
      const cleanName = username.trim();
      if (!cleanName) { uiToast("Escolha um nome de usuário"); return; }
      // Antes o erro era ignorado: o modal fechava como se tivesse salvo
      const { error: profErr } = await supabase.from("profiles").update({ username: cleanName, avatar: avatarUrl, bio, status_text: statusText }).eq("id", user.id);
      if (profErr) {
        uiToast(profErr.code === "23505" ? "Esse nome de usuário já está em uso" : "Erro ao salvar perfil: " + profErr.message);
        return;
      }
      setUsername(cleanName);
      setAvatar(avatarUrl || "😎");
      setAvatarFile(null);
      setAvatarRemoved(false);
      closeModal("showUsernameModal");
    } catch (e: any) {
      uiToast("Erro ao salvar perfil: " + (e?.message || e));
    } finally {
      setSavingProfile(false);
    }
  };

  const signOut = async () => { await supabase.auth.signOut(); router.push("/login"); };

  if (loading) {
    return <div className="h-screen w-screen bg-background flex items-center justify-center text-foreground">Carregando seu Discord... ⏳ {APP_VERSION}</div>;
  }

  return (
    <VoiceProvider>
    <div className="h-screen w-screen bg-background text-foreground overflow-hidden">

      {showMobileSidebar && <div className="fixed inset-0 bg-black/60 z-40 lg:hidden" onClick={() => setShowMobileSidebar(false)} />}
      {showMobileMembers && <div className="fixed inset-0 bg-black/60 z-40 lg:hidden" onClick={() => setShowMobileMembers(false)} />}

      {!showMobileSidebar && (
        <button onClick={() => setShowMobileSidebar(true)} className="fixed top-3 left-3 z-30 lg:hidden p-3 bg-accent hover:bg-accent-hover rounded-xl shadow-lg shadow-black/40 active:scale-95 transition-all">
          <Menu className="w-6 h-6 text-foreground" />
        </button>
      )}

      {!showMobileMembers && (
        <button onClick={() => setShowMobileMembers(true)} className="fixed top-3 right-3 z-30 lg:hidden p-3 bg-surface-active hover:bg-border rounded-xl shadow-lg shadow-black/40 active:scale-95 transition-all">
          <Users className="w-6 h-6 text-foreground" />
        </button>
      )}

      <div className="flex h-full">

      <ServerRail
        servers={servers}
        selectedServer={selectedServer}
        viewMode={viewMode}
        showMobileSidebar={showMobileSidebar}
        onSelectDM={() => setViewMode("dm")}
        onSelectServer={(server) => { setViewMode("server"); setSelectedServer(server.id); setSelectedChannel(server.channels[0]?.id || ""); setShowMobileSidebar(false); }}
        onEditServer={openEditServer}
        onAddServer={openCreateServer}
        onJoinServer={() => useModalStore.getState().openModal("showJoinModal")}
        unreadByServer={unreadByServer}
        unreadDMCount={Object.values(unread).reduce((a, b) => a + b, 0)}
      />

      <ChannelSidebar
        dmConversations={dmConversations}
        friendsList={friends.friends}
        incomingRequests={friends.incoming}
        outgoingRequests={friends.outgoing}
        sendingFriend={friends.sending}
        onAddFriend={friends.sendRequest}
        onAcceptFriend={friends.accept}
        onRejectFriend={friends.reject}
        onCancelFriend={friends.cancelOutgoing}
        onRemoveFriend={friends.removeFriend}
        onFriendDM={startDMWith}
        activeVoice={active}
        onJoinVoice={joinVoiceChannel}
        unreadDMs={unread}
        onlineMembers={onlineMembers}
        setNewDMUsername={setNewDMUsername}
        currentServer={currentServer}
        userId={user?.id}
        openEditServer={openEditServer}
        deleteServer={deleteServer}
        createChannel={createChannel}
        deleteChannel={deleteChannel}
        onSignOut={signOut}
        onViewProfile={openProfile}
        onLeaveServer={() => leaveServer(user?.id)}
        channelUnread={channelUnread}
        onOpenSettings={() => setShowSettings(true)}
        canManageChannels={isOwner || roles.hasPermission(myId, "manage_channels")}
      />

      <ChatArea
        dmConversations={dmConversations}
        dmMessages={dmMessages}
        dmInput={dmInput}
        setDmInput={typeDM}
        handleDMSend={sendDM}
        onlineMembers={onlineMembers}
        currentChannel={currentChannel}
        serverName={currentServer?.name}
        channelMessages={channelMessages}
        systemMessages={systemMessages}
        input={input}
        setInput={typeChannel}
        handleSend={sendChannel}
        onEditMessage={editMessage}
        onDeleteMessage={deleteMessage}
        onEditDM={editDMMessage}
        onDeleteDM={deleteDMMessage}
        onInvite={openInviteModal}
        onShowBookmarks={() => setShowBookmarks(true)}
        reactions={reactions}
        onToggleReaction={toggleReaction}
        dmReactions={dmReactions}
        onToggleDMReaction={toggleDMReaction}
        replyTo={replyTo}
        setReplyTo={setReplyTo}
        dmReplyTo={dmReplyTo}
        setDmReplyTo={setDmReplyTo}
        pendingFile={pendingFile}
        uploading={uploading}
        onAttachFile={attachFile}
        onClearFile={() => setPendingFile(null)}
        pendingDmFile={pendingDmFile}
        uploadingDm={uploadingDm}
        onAttachDmFile={attachDmFile}
        onClearDmFile={() => setPendingDmFile(null)}
        typingChannel={chTyping.typingUsers}
        typingDM={dmTyping.typingUsers}
        onBlurChannel={chTyping.notifyStop}
        onBlurDM={dmTyping.notifyStop}
        mentionCandidates={sidebarProfiles}
        dmMentionCandidates={dmConversations.find((d) => d.id === selectedDM)?.participants || []}
        onViewProfile={openProfile}
        hasMore={hasMore}
        loadingOlder={loadingOlder}
        loadingMessages={loadingMessages}
        onLoadOlder={loadOlder}
        dmHasMore={dmHasMore}
        dmLoadingOlder={dmLoadingOlder}
        onLoadOlderDM={loadOlderDM}
        pinnedIds={pinnedIds}
        canPinMsg={canPin}
        onTogglePin={togglePin}
        isOwner={isOwner}
        canModerateMessages={canModerate}
        onSetSlowMode={isOwner ? setChannelSlowMode : undefined}
        polls={polls}
        onToggleVote={toggleVote}
        onDeletePoll={deletePoll}
      />

      <MembersSidebar
        showMobileMembers={showMobileMembers}
        onlineMembers={sidebarOnline}
        allProfiles={sidebarProfiles}
        status={presenceStatus}
        onViewProfile={openProfile}
        canKick={(uid) => canKickMembers && uid !== myId && uid !== currentServer?.owner_id && serverMgr.members.some((m) => m.user_id === uid)}
        canBan={(uid) => canBanMembers && uid !== myId && uid !== currentServer?.owner_id && serverMgr.members.some((m) => m.user_id === uid)}
        onKick={(userId) => {
          const member = serverMgr.members.find(m => m.user_id === userId);
          if (member) serverMgr.kick(member, user?.id);
        }}
        onBan={(userId) => {
          const member = serverMgr.members.find(m => m.user_id === userId);
          if (member) serverMgr.ban(member, user?.id);
        }}
      />
      </div>

      {showUsernameModal && (
        <UsernameModal
          userEmail={user?.email}
          username={username}
          setUsername={setUsername}
          avatar={avatarRemoved ? "😎" : avatar}
          onFile={setAvatarFile}
          onRemovePhoto={() => setAvatarRemoved(true)}
          bio={bio}
          setBio={setBio}
          statusText={statusText}
          setStatusText={setStatusText}
          saving={savingProfile}
          onClose={() => { closeModal("showUsernameModal"); setAvatarFile(null); setAvatarRemoved(false); }}
          onSave={saveProfile}
        />
      )}

      {showCreateServerModal && (
        <ServerModal
          editingServer={editingServer}
          newServerName={newServerName}
          setNewServerName={setNewServerName}
          newServerIcon={newServerIcon}
          setNewServerIcon={setNewServerIcon}
          newServerImage={newServerImage}
          setNewServerImage={setNewServerImage}
          newServerPreview={newServerPreview}
          setNewServerPreview={setNewServerPreview}
          creatingServer={creatingServer}
          onClose={() => closeModal("showCreateServerModal")}
          onSave={handleServerSave}
        />
      )}

      {showNewDMModal && (
        <NewDMModal
          newDMUsername={newDMUsername}
          setNewDMUsername={setNewDMUsername}
          creatingDM={creatingDM}
          onClose={() => closeModal("showNewDMModal")}
          onCreate={createDM}
        />
      )}

      {showCreateChannelModal && (
        <ChannelModal
          serverName={currentServer?.name}
          newChannelName={newChannelName}
          setNewChannelName={setNewChannelName}
          newChannelType={newChannelType}
          setNewChannelType={setNewChannelType}
          newChannelIcon={newChannelIcon}
          setNewChannelIcon={setNewChannelIcon}
          newChannelImage={newChannelImage}
          setNewChannelImage={setNewChannelImage}
          newChannelPreview={newChannelPreview}
          setNewChannelPreview={setNewChannelPreview}
          creatingChannel={creatingChannel}
          slowMode={newChannelSlowMode}
          setSlowMode={setNewChannelSlowMode}
          onClose={() => closeModal("showCreateChannelModal")}
          onCreate={handleCreateChannel}
        />
      )}
      {showMembersModal && currentServer && (
        <MembersModal
          serverName={currentServer.name}
          isOwner={isOwner}
          userId={user?.id}
          members={serverMgr.members}
          invites={serverMgr.invites}
          roles={roles.roles}
          memberRoles={roles.memberRoles}
          onKick={(m) => serverMgr.kick(m, user?.id)}
          onBan={(m) => serverMgr.ban(m, user?.id)}
          onRevoke={serverMgr.revokeInvite}
          onCreateInvite={(maxUses, expiresHours) => serverMgr.createInvite(user?.id, maxUses, expiresHours)}
          onAssignRole={(uid, rid) => roles.assignRole(uid, rid)}
          onRemoveRole={(uid, rid) => roles.removeRole(uid, rid)}
          onClose={() => closeModal("showMembersModal")}
        />
      )}

      {showJoinModal && (
        <JoinModal
          code={joinCode}
          setCode={setJoinCode}
          joining={joining}
          onClose={() => closeModal("showJoinModal")}
          onJoin={joinWithCode}
        />
      )}

      {toast && (
        <button
          onClick={openToast}          className="fixed bottom-4 right-4 z-[60] w-80 max-w-[calc(100vw-2rem)] bg-surface border border-accent rounded-lg p-3 shadow-2xl flex items-start gap-3 text-left hover:brightness-110 transition"
        >
          <span className="w-9 h-9 rounded-full bg-accent flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4 text-foreground" />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-semibold text-foreground truncate">
              {toast.kind === "dm" ? `DM de ${toast.from}` : `${toast.from} mencionou você`}
            </span>
            <span className="block text-xs text-zinc-400 truncate">{toast.snippet || "Nova mensagem"}</span>
          </span>
          <span
            onClick={(e) => { e.stopPropagation(); dismiss(); }}
            className="p-1 hover:bg-surface-hover rounded shrink-0"
          >
            <X className="w-3.5 h-3.5 text-zinc-400" />
          </span>
        </button>
      )}
      {viewProfile && (
        <ProfileCard
          profile={{ ...viewProfile, roles: roles.getUserRoles(viewProfile.id).map((r) => ({ name: r.name, color: r.color })) }}
          status={profileStatus(viewProfile.id)}
          isSelf={viewProfile.id === user?.id}
          onClose={() => setViewProfile(null)}
          onEdit={() => { setViewProfile(null); useModalStore.getState().openModal("showUsernameModal"); }}
          onSendDM={dmFromCard}
        />
      )}
      {showPinsModal && (
        <PinsModal
          channelName={currentChannel?.name}
          pins={pins}
          onJump={jumpToMessage}
          onUnpin={togglePin}
          canManage={canModerate}
          onClose={() => closeModal("showPinsModal")}
        />
      )}
      {showPollModal && (
        <PollModal
          onClose={() => closeModal("showPollModal")}
          onCreate={createPoll}
        />
      )}
      {showRolesModal && (
        <RolesModal
          roles={roles.roles}
          onCreateRole={roles.createRole}
          onUpdateRole={roles.updateRole}
          onDeleteRole={roles.deleteRole}
          onClose={() => closeModal("showRolesModal")}
        />
      )}
      {showWebhooksModal && currentServer && selectedChannel && (
        <WebhooksModal
          channelId={selectedChannel}
          serverId={currentServer.id}
          onClose={() => closeModal("showWebhooksModal")}
        />
      )}
      {showSettings && (
        <SettingsModal
          settings={settingsState}
          onChange={setSettingsState}
          onClose={() => setShowSettings(false)}
        />
      )}
      {showGlobalSearch && (
        <GlobalSearch
          supabase={supabase}
          servers={servers}
          onJump={(serverId, channelId, messageId) => {
            setViewMode("server");
            setSelectedServer(serverId);
            setSelectedChannel(channelId);
            jumpToMessage(messageId);
          }}
          onClose={() => setShowGlobalSearch(false)}
        />
      )}
      {showBookmarks && (
        <BookmarksModal
          bookmarks={bookmarkEntries}
          onRemove={removeBookmark}
          onClose={() => setShowBookmarks(false)}
          onJump={(serverId, channelId, messageId) => {
            setViewMode("server");
            setSelectedServer(serverId);
            setSelectedChannel(channelId);
            jumpToMessage(messageId);
          }}
        />
      )}
      <Toaster />
      <ImageLightbox />
    </div>
    </VoiceProvider>
  );
}
