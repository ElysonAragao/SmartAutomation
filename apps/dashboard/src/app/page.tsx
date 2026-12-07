'use client';

import React, { useState, useEffect } from 'react';
import {
  Zap,
  Settings,
  Calendar,
  History,
  Thermometer,
  Wifi,
  Globe,
  Trash2,
  Plus,
  X,
  Check,
  Power,
  Key,
  Layers,
  Tag
} from 'lucide-react';
import mqtt from 'mqtt';
import { RelayCard } from '@/components/RelayCard';
import { GroupCard, RelayGroup, GroupTimer } from '@/components/GroupCard';
import { db, auth, firebaseConfig } from '@/lib/firebase';
import { signInWithEmailAndPassword, signOut, onAuthStateChanged, User, createUserWithEmailAndPassword, getAuth as getFirebaseAuth, sendPasswordResetEmail, updatePassword } from 'firebase/auth';
import { initializeApp, getApps } from 'firebase/app';
import {
  collection,
  onSnapshot,
  doc,
  updateDoc,
  setDoc,
  query,
  orderBy,
  getDocs,
  deleteDoc
} from 'firebase/firestore';
import { motion, AnimatePresence } from 'framer-motion';

interface Schedule {
  id: string;
  label: string;
  days: number[];
  time: string;
  action: 'on' | 'off';
  relayIds: number[];
  groupIds?: string[];
  enabled: boolean;
}

// Mock data while Firebase is being configured
const INITIAL_RELAYS = [
  { id: 1, label: '...', is_on: false },
  { id: 2, label: '...', is_on: false },
  { id: 3, label: '...', is_on: false },
  { id: 4, label: '...', is_on: false },
  { id: 5, label: '...', is_on: false },
  { id: 6, label: '...', is_on: false },
  { id: 7, label: '...', is_on: false },
  { id: 8, label: '...', is_on: false },
];

export default function Dashboard() {
  const [relays, setRelays] = useState(INITIAL_RELAYS);
  const [temp, setTemp] = useState(24.5);
  const [isBrokerConnected, setIsBrokerConnected] = useState(false);
  const [isDeviceOnline, setIsDeviceOnline] = useState(false);
  const [loadingRelayId, setLoadingRelayId] = useState<number | null>(null);
  const [deviceId, setDeviceId] = useState('');
  const [deviceIp, setDeviceIp] = useState('...');
  const [boxDescriptions, setBoxDescriptions] = useState<Record<string, string>>({});

  // Groups State
  const [groups, setGroups] = useState<RelayGroup[]>([]);
  const [loadingGroupId, setLoadingGroupId] = useState<string | null>(null);
  const [activeGroupTimers, setActiveGroupTimers] = useState<Record<string, GroupTimer>>({});
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupRelaysInput, setGroupRelaysInput] = useState<number[]>([]);
  const [isSavingGroup, setIsSavingGroup] = useState(false);
  const groupsRef = React.useRef<RelayGroup[]>([]);

  useEffect(() => {
    groupsRef.current = groups;
  }, [groups]);

  // Auth & Profile State
  const [user, setUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<'master' | 'client' | null>(null);
  const [userBoxes, setUserBoxes] = useState<string[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [newPasswordValue, setNewPasswordValue] = useState('');
  const [confirmPasswordValue, setConfirmPasswordValue] = useState('');
  const [passwordChangeError, setPasswordChangeError] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [resetMessage, setResetMessage] = useState<{ type: 'success' | 'error', msg: string } | null>(null);

  const handleResetPassword = async () => {
    if (!email) {
      setResetMessage({ type: 'error', msg: 'Digite seu e-mail no campo acima primeiro.' });
      return;
    }
    try {
      if (auth) {
        await sendPasswordResetEmail(auth, email);
        setResetMessage({ type: 'success', msg: 'E-mail de recuperação enviado! Verifique sua caixa de entrada.' });
      }
    } catch (err: any) {
      console.error(err);
      if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-email') {
        setResetMessage({ type: 'error', msg: 'E-mail não encontrado na nossa base.' });
      } else {
        setResetMessage({ type: 'error', msg: 'Erro ao enviar e-mail de recuperação.' });
      }
    }
    setTimeout(() => setResetMessage(null), 5000);
  };

  const handleForcePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPasswordValue.length < 6) {
      setPasswordChangeError('A senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (newPasswordValue !== confirmPasswordValue) {
      setPasswordChangeError('As senhas não coincidem.');
      return;
    }
    setIsChangingPassword(true);
    setPasswordChangeError('');
    try {
      if (auth && auth.currentUser && user?.email) {
        await updatePassword(auth.currentUser, newPasswordValue);
        await updateDoc(doc(db, 'users', user.email), {
          mustChangePassword: false
        });
        setMustChangePassword(false);
      }
    } catch (err: any) {
      console.error(err);
      if (err.code === 'auth/requires-recent-login') {
        setPasswordChangeError('Por motivos de segurança, saia e faça login novamente antes de trocar a senha.');
      } else {
        setPasswordChangeError('Erro ao alterar a senha. Tente novamente.');
      }
    } finally {
      setIsChangingPassword(false);
    }
  };

  const [mqttClient, setMqttClient] = useState<any>(null);

  // Timers State
  const [activeTimers, setActiveTimers] = useState<{
    [key: number]: {
      type: 'delay_on' | 'on_for' | 'delay_off';
      timeLeft: number;
      totalDuration: number;
      durationY?: number;
    }
  }>({});

  // Weekly Schedules State
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [selectedRelayForNewSchedule, setSelectedRelayForNewSchedule] = useState<number | null>(null);

  // Schedule Form State
  const [scheduleLabel, setScheduleLabel] = useState('');
  const [scheduleTime, setScheduleTime] = useState('12:00');
  const [scheduleAction, setScheduleAction] = useState<'on' | 'off'>('on');
  const [scheduleDays, setScheduleDays] = useState<number[]>([]);
  const [scheduleRelays, setScheduleRelays] = useState<number[]>([]);
  const [scheduleGroups, setScheduleGroups] = useState<string[]>([]);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [isAddingSchedule, setIsAddingSchedule] = useState(false);

  // Track executed schedules to prevent duplicates in the same minute
  const [executedSchedules, setExecutedSchedules] = useState<{ [key: string]: string }>({});

  useEffect(() => {
    if (!auth) {
      setAuthLoading(false);
      return;
    }
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setIsLoggingIn(true);
    try {
      if (auth) {
        await signInWithEmailAndPassword(auth, email, password);
      } else {
        throw new Error('Autenticação não configurada.');
      }
    } catch (err: any) {
      console.error(err);
      if (err.code === 'auth/invalid-credential') {
        setLoginError('E-mail ou senha incorretos.');
      } else if (err.code === 'auth/unauthorized-domain') {
        setLoginError('Domínio não autorizado no Firebase.');
      } else {
        setLoginError(err.message || 'Erro ao fazer login.');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    if (auth) {
      await signOut(auth);
      setDeviceId('');
      setUserRole(null);
      setUserBoxes([]);
      setEmail('');
      setPassword('');
      setLoginError('');
    }
  };

  // Fetch User Profile Data
  useEffect(() => {
    if (!db || !user?.email) return;

    const userRef = doc(db, 'users', user.email);
    const unsubscribeProfile = onSnapshot(userRef, async (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setUserRole(data.role || 'client');
        setUserBoxes(data.boxes || []);
        if (data.mustChangePassword) setMustChangePassword(true);
        setCanAccessIP(!!data.canAccessIP);

        // Auto-select first box if none selected
        if (data.boxes && data.boxes.length > 0) {
          setDeviceId(prev => prev === '' || !data.boxes.includes(prev) ? data.boxes[0] : prev);
        } else {
          setDeviceId('');
        }
      } else {
        // Create initial profile
        const isMaster = user.email === 'elysonaragao@gmail.com';
        const initialProfile = {
          role: isMaster ? 'master' : 'client',
          boxes: isMaster ? ['Cx-0001'] : [],
          email: user.email
        };
        await setDoc(userRef, initialProfile);
      }
    });

    return () => unsubscribeProfile();
  }, [user]);

  const [canAccessIP, setCanAccessIP] = useState(false);

  // Admin State
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [allUsers, setAllUsers] = useState<any[]>([]);

  // Create Client State
  const [newClientEmail, setNewClientEmail] = useState('');
  const [newClientPassword, setNewClientPassword] = useState('123456');
  const [newClientBoxes, setNewClientBoxes] = useState('');
  const [newClientCanAccessIP, setNewClientCanAccessIP] = useState(false);
  const [isCreatingClient, setIsCreatingClient] = useState(false);
  const [createClientStatus, setCreateClientStatus] = useState<{ type: 'error' | 'success', msg: string } | null>(null);

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientEmail || !newClientPassword) return;
    setIsCreatingClient(true);
    setCreateClientStatus(null);

    try {
      // O "Truque de Ouro": Conexão Secundária
      const secondaryApp = getApps().find(app => app.name === 'Secondary') || initializeApp(firebaseConfig, 'Secondary');
      const secondaryAuth = getFirebaseAuth(secondaryApp);

      // Cria o usuário na conta secundária
      await createUserWithEmailAndPassword(secondaryAuth, newClientEmail, newClientPassword);

      // Salva o perfil no Firestore
      const boxesArray = newClientBoxes.split(',').map(b => b.trim()).filter(b => b !== '');
      await setDoc(doc(db, 'users', newClientEmail), {
        role: 'client',
        boxes: boxesArray,
        email: newClientEmail,
        mustChangePassword: true,
        canAccessIP: newClientCanAccessIP
      });

      setCreateClientStatus({ type: 'success', msg: 'Cliente criado com sucesso!' });
      setNewClientEmail('');
      setNewClientBoxes('');
      setNewClientCanAccessIP(false);
      // Mantém a senha padrão 123456 para o próximo cadastro se quiser
    } catch (err: any) {
      console.error(err);
      if (err.code === 'auth/email-already-in-use') {
        // O usuário ainda existe no Auth. Vamos atualizar/recriar o documento no Firestore!
        const boxesArray = newClientBoxes.split(',').map(b => b.trim()).filter(b => b !== '');
        await setDoc(doc(db, 'users', newClientEmail), {
          role: 'client',
          boxes: boxesArray,
          email: newClientEmail,
          mustChangePassword: true,
          canAccessIP: newClientCanAccessIP
        });
        setCreateClientStatus({ type: 'success', msg: 'Perfil do cliente recriado com sucesso!' });
        setNewClientEmail('');
        setNewClientBoxes('');
        setNewClientCanAccessIP(false);
      } else {
        setCreateClientStatus({ type: 'error', msg: 'Erro ao criar cliente: ' + err.message });
      }
    } finally {
      setIsCreatingClient(false);
      // Limpa a mensagem após 5 segundos
      setTimeout(() => setCreateClientStatus(null), 5000);
    }
  };

  useEffect(() => {
    if (!db || userRole !== 'master') return;
    const usersRef = collection(db, 'users');
    const unsubscribe = onSnapshot(usersRef, (snapshot) => {
      setAllUsers(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    return () => unsubscribe();
  }, [userRole]);

  useEffect(() => {
    let unsubscribeFirestore = () => { };

    if (db && deviceId && user) {
      const relaysRef = collection(db, 'boxes', deviceId, 'relays');
      const q = query(relaysRef, orderBy('id', 'asc'));

      setRelays(INITIAL_RELAYS);

      unsubscribeFirestore = onSnapshot(q, (snapshot) => {
        const data = snapshot.docs.map(doc => ({
          ...doc.data()
        })) as any[];

        setRelays(prev => {
          return INITIAL_RELAYS.map(initial => {
            const dbRelay = data.find(d => d.id === initial.id);
            if (dbRelay) {
              const current = prev.find(r => r.id === initial.id);
              return { ...dbRelay, is_on: current ? current.is_on : false };
            }
            const current = prev.find(r => r.id === initial.id);
            return { ...initial, is_on: current ? current.is_on : false };
          });
        });
      });

    }

    const mqttUrl = process.env.NEXT_PUBLIC_MQTT_URL;
    const mqttUser = process.env.NEXT_PUBLIC_MQTT_USER;
    const mqttPass = process.env.NEXT_PUBLIC_MQTT_PASS;

    if (!mqttUrl || !deviceId || !user) {
      setIsBrokerConnected(false);
      return () => unsubscribeFirestore();
    }

    setIsDeviceOnline(false); // Reset online status when switching devices

    const client = mqtt.connect(mqttUrl, {
      clientId: `nextjs_dash_${Math.random().toString(16).substring(2, 10)}`,
      username: mqttUser,
      password: mqttPass,
      connectTimeout: 7000,
      reconnectPeriod: 2000,
    });

    client.on('connect', () => {
      console.log(`✅ Conectado ao HiveMQ! Monitorando: ${deviceId}`);
      setIsBrokerConnected(true);

      if (deviceId) {
        const statusTopic = `esp32/${deviceId}/status/#`;
        client.subscribe(statusTopic, (err) => {
          if (!err) console.log(`📡 Inscrito com sucesso em: ${statusTopic}`);
        });
      }
    });

    client.on('message', (topic, payload) => {
      try {
        const data = JSON.parse(payload.toString());
        if (data.ip) {
          setDeviceIp(data.ip);
          localStorage.setItem(`last_device_ip_${deviceId}`, data.ip);
        }
        if (data.temperatura !== undefined) setTemp(data.temperatura);
        else if (data.value !== undefined) setTemp(data.value);

        if (data.reles && Array.isArray(data.reles)) {
          setRelays(prev => prev.map((r, idx) => ({
            ...r,
            is_on: data.reles[idx] !== undefined ? data.reles[idx] : r.is_on
          })));
        } else if (data.is_on !== undefined && data.id) {
          setRelays(prev => prev.map(r => r.id === data.id ? { ...r, is_on: data.is_on } : r));
        }
        setIsDeviceOnline(true);
      } catch (e) {
        console.warn("Error parsing MQTT message:", e);
      }
    });

    client.on('error', (err) => {
      console.warn("⚠️ Erro de Conexão MQTT:", err);
      setIsBrokerConnected(false);
    });

    client.on('close', () => {
      setIsBrokerConnected(false);
    });

    setMqttClient(client);

    return () => {
      if (client) client.end();
      if (unsubscribeFirestore) unsubscribeFirestore();
    };
  }, [deviceId]);

  useEffect(() => {
    if (db && deviceId && user) {
      const schedulesRef = collection(db, 'boxes', deviceId, 'schedules');
      const unsubscribe = onSnapshot(schedulesRef, (snapshot) => {
        const data = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as Schedule[];
        setSchedules(data);
      });
      return () => unsubscribe();
    } else {
      setSchedules([]);
    }
  }, [deviceId, user]);

  // Listen to box descriptions for all boxes the user has access to
  useEffect(() => {
    if (!db || !user || userBoxes.length === 0) {
      setBoxDescriptions({});
      return;
    }

    const unsubscribes = userBoxes.map((boxId) =>
      onSnapshot(doc(db, 'boxes', boxId), (docSnap) => {
        const desc = docSnap.exists() ? (docSnap.data().description || '') : '';
        setBoxDescriptions((prev) => {
          if (prev[boxId] === desc) return prev;
          return { ...prev, [boxId]: desc };
        });
      })
    );

    return () => {
      unsubscribes.forEach((unsub) => unsub());
    };
  }, [user, userBoxes]);

  // Listen to groups for the selected box
  useEffect(() => {
    setActiveGroupTimers({});
    if (db && deviceId && user) {
      const groupsRef = collection(db, 'boxes', deviceId, 'groups');
      const unsubscribe = onSnapshot(groupsRef, (snapshot) => {
        const data = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data()
        })) as RelayGroup[];
        data.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.name.localeCompare(b.name));
        setGroups(data);
      });
      return () => unsubscribe();
    } else {
      setGroups([]);
    }
  }, [deviceId, user]);

  // Group timers countdown interval
  useEffect(() => {
    const interval = setInterval(() => {
      setActiveGroupTimers((prev) => {
        const keys = Object.keys(prev);
        if (keys.length === 0) return prev;

        const next = { ...prev };
        let changed = false;

        keys.forEach((groupId) => {
          const timer = next[groupId];
          if (!timer) return;

          if (timer.timeLeft <= 1) {
            delete next[groupId];
            changed = true;

            const group = groupsRef.current.find((g) => g.id === groupId);
            if (group) {
              if (timer.type === 'delay_on') {
                handleToggleGroup(group, true);
              } else if (timer.type === 'on_for' || timer.type === 'delay_off') {
                handleToggleGroup(group, false);
              }
            }
          } else {
            next[groupId] = {
              ...timer,
              timeLeft: timer.timeLeft - 1
            };
            changed = true;
          }
        });

        return changed ? next : prev;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [mqttClient, deviceId, isBrokerConnected]);

  useEffect(() => {
    const interval = setInterval(() => {
      setActiveTimers(prev => {
        const next = { ...prev };
        let changed = false;

        Object.keys(next).forEach(key => {
          const relayId = parseInt(key);
          const timer = next[relayId];

          if (timer.timeLeft <= 1) {
            delete next[relayId];
            changed = true;

            if (timer.type === 'delay_on') {
              // "Ligar em" expirou — agora LIGA o interruptor
              handleToggle(relayId, true);
            } else if (timer.type === 'on_for') {
              handleToggle(relayId, false);
            } else if (timer.type === 'delay_off') {
              handleToggle(relayId, false);
            }
          } else {
            next[relayId] = {
              ...timer,
              timeLeft: timer.timeLeft - 1
            };
            changed = true;
          }
        });

        return changed ? next : prev;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [mqttClient, deviceId, isBrokerConnected]);

  useEffect(() => {
    const checkSchedules = () => {
      if (schedules.length === 0 || !mqttClient || !deviceId) return;

      const now = new Date();
      const day = now.getDay();
      const hourMin = now.toTimeString().substring(0, 5);
      const dateStr = now.toISOString().substring(0, 10);
      const execKey = `${dateStr} ${hourMin}`;

      schedules.forEach(schedule => {
        if (!schedule.enabled) return;
        if (!schedule.days.includes(day)) return;
        if (schedule.time !== hourMin) return;
        if (executedSchedules[schedule.id] === execKey) return;

        schedule.relayIds.forEach(relayId => {
          // Desativado no front-end: O Vercel Cron Job no backend agora é o responsável por executar as programações
          // e enviar o MQTT. Isso evita que a ação seja duplicada se você estiver com a tela aberta na hora exata.
          // handleToggle(relayId, schedule.action === 'on');
        });

        setExecutedSchedules(prev => ({
          ...prev,
          [schedule.id]: execKey
        }));
      });
    };

    const interval = setInterval(checkSchedules, 10000);
    return () => clearInterval(interval);
  }, [schedules, mqttClient, deviceId, executedSchedules, isBrokerConnected]);

  const startTimer = (relayId: number, type: 'delay_on' | 'on_for' | 'delay_off', seconds: number) => {
    cancelTimer(relayId);

    if (type === 'delay_on') {
      // "Ligar em" — aguarda X segundos e depois LIGA
      setActiveTimers(prev => ({
        ...prev,
        [relayId]: {
          type,
          timeLeft: seconds,
          totalDuration: seconds
        }
      }));
    } else if (type === 'on_for') {
      // "Ligar por" — desliga primeiro, depois liga por X seg, depois desliga
      handleToggle(relayId, false);
      setTimeout(() => {
        handleToggle(relayId, true);
      }, 300);
      setActiveTimers(prev => ({
        ...prev,
        [relayId]: {
          type,
          timeLeft: seconds,
          totalDuration: seconds
        }
      }));
    } else if (type === 'delay_off') {
      // "Desligar em" — apenas liga se estiver desligado, depois desliga após X seg
      const relay = relays.find(r => r.id === relayId);
      if (!relay?.is_on) {
        handleToggle(relayId, true);
      }
      setActiveTimers(prev => ({
        ...prev,
        [relayId]: {
          type,
          timeLeft: seconds,
          totalDuration: seconds
        }
      }));
    }
  };

  const cancelTimer = (relayId: number) => {
    setActiveTimers(prev => {
      const next = { ...prev };
      delete next[relayId];
      return next;
    });
  };

  const handleSaveSchedule = async (newSchedule: Omit<Schedule, 'id'> & { id?: string }) => {
    if (db && deviceId) {
      const schedulesRef = collection(db, 'boxes', deviceId, 'schedules');
      if (newSchedule.id) {
        const docRef = doc(db, 'boxes', deviceId, 'schedules', newSchedule.id);
        await setDoc(docRef, newSchedule, { merge: true });
      } else {
        const docRef = doc(schedulesRef);
        await setDoc(docRef, { ...newSchedule, id: docRef.id });
      }
    } else {
      if (newSchedule.id) {
        setSchedules(prev => prev.map(s => s.id === newSchedule.id ? { ...s, ...newSchedule } as Schedule : s));
      } else {
        const localId = `local_${Math.random().toString(36).substr(2, 9)}`;
        setSchedules(prev => [...prev, { ...newSchedule, id: localId } as Schedule]);
      }
    }
  };

  const handleDeleteSchedule = async (scheduleId: string) => {
    if (db && deviceId) {
      await deleteDoc(doc(db, 'boxes', deviceId, 'schedules', scheduleId));
    } else {
      setSchedules(prev => prev.filter(s => s.id !== scheduleId));
    }
  };

  const handleToggleSchedule = async (scheduleId: string, enabled: boolean) => {
    if (db && deviceId) {
      await updateDoc(doc(db, 'boxes', deviceId, 'schedules', scheduleId), { enabled });
    } else {
      setSchedules(prev => prev.map(s => s.id === scheduleId ? { ...s, enabled } : s));
    }
  };

  const handleRename = async (id: number, newLabel: string) => {
    setRelays(prev => prev.map(r => r.id === id ? { ...r, label: newLabel } : r));
    try {
      if (db) {
        await setDoc(doc(db, "boxes", deviceId, "relays", `relay_${id}`), { id: id, label: newLabel }, { merge: true });
      }
    } catch (error) {
      console.warn("Erro ao salvar no Firestore:", error);
    }
  };

  const handleSaveBoxDescription = async (targetBoxId: string, newDescription: string) => {
    const trimmed = newDescription.trim();
    setBoxDescriptions((prev) => ({ ...prev, [targetBoxId]: trimmed }));
    try {
      if (db && targetBoxId) {
        await setDoc(doc(db, 'boxes', targetBoxId), { description: trimmed }, { merge: true });
      }
    } catch (error) {
      console.warn('Erro ao salvar descrição da caixa no Firestore:', error);
    }
  };

  const openCreateGroupModal = () => {
    setEditingGroupId(null);
    setGroupNameInput(`Grupo ${String(groups.length + 1).padStart(2, '0')}`);
    setGroupRelaysInput([]);
    setShowGroupModal(true);
  };

  const openEditGroupModal = (group: RelayGroup) => {
    setEditingGroupId(group.id);
    setGroupNameInput(group.name);
    setGroupRelaysInput([...(group.relayIds || [])]);
    setShowGroupModal(true);
  };

  const handleSaveGroup = async () => {
    const trimmedName = groupNameInput.trim();
    if (!trimmedName) {
      alert('Informe um nome para o grupo.');
      return;
    }
    if (groupRelaysInput.length === 0) {
      alert('Selecione pelo menos um interruptor para o grupo.');
      return;
    }

    const sortedRelays = Array.from(new Set(groupRelaysInput)).sort((a, b) => a - b);
    setIsSavingGroup(true);

    try {
      if (db && deviceId) {
        if (editingGroupId) {
          const docRef = doc(db, 'boxes', deviceId, 'groups', editingGroupId);
          await setDoc(docRef, { name: trimmedName, relayIds: sortedRelays }, { merge: true });
        } else {
          const groupsRefCol = collection(db, 'boxes', deviceId, 'groups');
          const docRef = doc(groupsRefCol);
          await setDoc(docRef, {
            id: docRef.id,
            name: trimmedName,
            relayIds: sortedRelays,
            createdAt: Date.now()
          });
        }
      } else {
        if (editingGroupId) {
          setGroups((prev) =>
            prev.map((g) => (g.id === editingGroupId ? { ...g, name: trimmedName, relayIds: sortedRelays } : g))
          );
        } else {
          const localId = `local_grp_${Math.random().toString(36).substring(2, 9)}`;
          setGroups((prev) => [
            ...prev,
            { id: localId, name: trimmedName, relayIds: sortedRelays, createdAt: Date.now() }
          ]);
        }
      }
      setShowGroupModal(false);
    } catch (error) {
      console.warn('Erro ao salvar grupo no Firestore:', error);
      alert('Erro ao salvar grupo. Tente novamente.');
    } finally {
      setIsSavingGroup(false);
    }
  };

  const handleRenameGroup = async (groupId: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g)));
    try {
      if (db && deviceId) {
        await setDoc(doc(db, 'boxes', deviceId, 'groups', groupId), { name: trimmed }, { merge: true });
      }
    } catch (error) {
      console.warn('Erro ao renomear grupo no Firestore:', error);
    }
  };

  const handleDeleteGroup = async (group: RelayGroup) => {
    if (!window.confirm(`Deseja realmente excluir o grupo "${group.name}"?`)) return;
    cancelGroupTimer(group.id);
    try {
      if (db && deviceId) {
        await deleteDoc(doc(db, 'boxes', deviceId, 'groups', group.id));
        // Remove referência desse grupo de eventuais programações vinculadas
        const affectedSchedules = schedules.filter((s) => s.groupIds?.includes(group.id));
        await Promise.all(
          affectedSchedules.map((s) =>
            updateDoc(doc(db, 'boxes', deviceId, 'schedules', s.id), {
              groupIds: (s.groupIds || []).filter((gid) => gid !== group.id)
            })
          )
        );
      } else {
        setGroups((prev) => prev.filter((g) => g.id !== group.id));
      }
    } catch (error) {
      console.warn('Erro ao excluir grupo no Firestore:', error);
    }
  };

  const handleToggleGroup = async (group: RelayGroup, newState: boolean) => {
    if (!mqttClient || !group.relayIds || group.relayIds.length === 0) return;

    if (!isBrokerConnected) {
      const localIP = localStorage.getItem(`last_device_ip_${deviceId}`);
      if (localIP) {
        if (userRole === 'master' || canAccessIP) {
          alert("Sem conexão com a nuvem. Abrindo painel de contingência na rede local...");
          window.open(`http://${localIP}`, '_blank');
        } else {
          alert("Sem conexão com a nuvem e você não tem permissão para acesso local (IP).");
        }
      } else {
        alert("O dispositivo está offline e não temos um IP local salvo para acesso direto.");
      }
      return;
    }

    setLoadingGroupId(group.id);
    const uniqueRelayIds = Array.from(new Set(group.relayIds)).sort((a, b) => a - b);

    uniqueRelayIds.forEach((relayId, index) => {
      setTimeout(() => {
        const payload = { id: relayId, action: newState ? 'on' : 'off', tempo: 0 };
        mqttClient.publish(`esp32/${deviceId}/comando/rele`, JSON.stringify(payload));
      }, index * 80);
    });

    const totalDelay = uniqueRelayIds.length * 80 + 400;
    setTimeout(() => {
      setRelays((prev) =>
        prev.map((r) => (uniqueRelayIds.includes(r.id) ? { ...r, is_on: newState } : r))
      );
      setLoadingGroupId(null);
    }, totalDelay);
  };

  const cancelGroupTimer = (groupId: string) => {
    setActiveGroupTimers((prev) => {
      const next = { ...prev };
      delete next[groupId];
      return next;
    });
  };

  const startGroupTimer = (groupId: string, type: 'delay_on' | 'on_for' | 'delay_off', seconds: number) => {
    const group = groups.find((g) => g.id === groupId);
    if (!group || group.relayIds.length === 0) return;

    cancelGroupTimer(groupId);

    if (type === 'delay_on') {
      setActiveGroupTimers((prev) => ({
        ...prev,
        [groupId]: { type, timeLeft: seconds, totalDuration: seconds }
      }));
    } else if (type === 'on_for') {
      handleToggleGroup(group, false);
      const waitMs = Math.max(350, group.relayIds.length * 80 + 150);
      setTimeout(() => {
        handleToggleGroup(group, true);
      }, waitMs);
      setActiveGroupTimers((prev) => ({
        ...prev,
        [groupId]: { type, timeLeft: seconds, totalDuration: seconds }
      }));
    } else if (type === 'delay_off') {
      const anyOff = group.relayIds.some((rid) => !relays.find((r) => r.id === rid)?.is_on);
      if (anyOff) {
        handleToggleGroup(group, true);
      }
      setActiveGroupTimers((prev) => ({
        ...prev,
        [groupId]: { type, timeLeft: seconds, totalDuration: seconds }
      }));
    }
  };

  const handleLogout = () => {
    setDeviceId('');
    setDeviceIp('...');
    setIsDeviceOnline(false);
    setActiveTimers({});
  };

  const handleToggle = async (id: number, newState: boolean, seconds?: number) => {
    if (!mqttClient) return;

    // Fallback: Se não houver conexão com o MQTT
    if (!isBrokerConnected) {
      const localIP = localStorage.getItem(`last_device_ip_${deviceId}`);
      if (localIP) {
        if (userRole === 'master' || canAccessIP) {
          alert("Sem conexão com a nuvem. Abrindo painel de contingência na rede local...");
          window.open(`http://${localIP}`, '_blank');
        } else {
          alert("Sem conexão com a nuvem e você não tem permissão para acesso local (IP).");
        }
      } else {
        alert("O dispositivo está offline e não temos um IP local salvo para acesso direto.");
      }
      return;
    }

    setLoadingRelayId(id);
    const payload = { id: id, action: newState ? "on" : "off", tempo: seconds || 0 };
    mqttClient.publish(`esp32/${deviceId}/comando/rele`, JSON.stringify(payload));
    setTimeout(() => {
      setRelays(prev => prev.map(r => r.id === id ? { ...r, is_on: newState } : r));
      setLoadingRelayId(null);
    }, 500);
  };

  const handleSetAll = (state: boolean) => {
    if (!mqttClient) return;

    // Fallback: Se não houver conexão com o MQTT
    if (!isBrokerConnected) {
      const localIP = localStorage.getItem(`last_device_ip_${deviceId}`);
      if (localIP) {
        if (userRole === 'master' || canAccessIP) {
          alert("Sem conexão com a nuvem. Abrindo painel de contingência na rede local...");
          window.open(`http://${localIP}`, '_blank');
        } else {
          alert("Sem conexão com a nuvem e você não tem permissão para acesso local (IP).");
        }
      }
      return;
    }

    mqttClient.publish(`esp32/${deviceId}/comando/rele`, JSON.stringify({ all: state }));
    setRelays(prev => prev.map(r => ({ ...r, is_on: state })));
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#020617] flex flex-col items-center justify-center">
        <Zap className="w-12 h-12 text-indigo-500 animate-pulse mb-4" />
        <p className="text-slate-400 font-bold animate-pulse">Carregando sistema...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#020617] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-[2rem] p-8 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-indigo-500 via-purple-500 to-indigo-500" />

          <div className="flex flex-col items-center mb-8">
            <div className="w-16 h-16 bg-indigo-600/20 rounded-2xl flex items-center justify-center mb-6">
              <Zap className="text-indigo-500 w-8 h-8 fill-indigo-500/50" />
            </div>
            <h1 className="text-2xl font-extrabold text-white text-center">SmartAutomation</h1>
            <p className="text-slate-500 text-sm font-medium mt-2">Faça login para acessar suas centrais</p>
          </div>

          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2 ml-1">E-mail</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-800 focus:border-indigo-500 focus:bg-slate-900 text-white rounded-xl px-4 py-3 outline-none transition-all font-medium placeholder-slate-600"
                placeholder="seu@email.com"
              />
            </div>
            <div className="relative">
              <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2 ml-1">Senha</label>
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-800 focus:border-indigo-500 focus:bg-slate-900 text-white rounded-xl px-4 py-3 outline-none transition-all font-medium placeholder-slate-600"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-4 top-[38px] text-slate-500 hover:text-white transition-colors text-sm font-medium"
              >
                {showPassword ? "Ocultar" : "Mostrar"}
              </button>
            </div>

            <div className="flex justify-end mt-1">
              <button
                type="button"
                onClick={handleResetPassword}
                className="text-xs font-bold text-indigo-400 hover:text-indigo-300 transition-colors"
              >
                Esqueci minha senha
              </button>
            </div>

            {resetMessage && (
              <div className={`border text-sm p-3 rounded-xl font-medium text-center ${resetMessage.type === 'success' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-rose-500/10 border-rose-500/20 text-rose-500'}`}>
                {resetMessage.msg}
              </div>
            )}

            {loginError && (
              <div className="bg-rose-500/10 border border-rose-500/20 text-rose-500 text-sm p-3 rounded-xl font-medium text-center">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoggingIn}
              className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98] text-white rounded-xl font-bold transition-all flex items-center justify-center gap-2 mt-2 disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {isLoggingIn ? 'Entrando...' : 'Entrar no Painel'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (mustChangePassword) {
    return (
      <div className="min-h-screen bg-[#020617] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-[2rem] p-8 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-500" />

          <div className="flex flex-col items-center mb-8">
            <div className="w-16 h-16 bg-emerald-600/20 rounded-2xl flex items-center justify-center mb-6">
              <Settings className="text-emerald-500 w-8 h-8" />
            </div>
            <h1 className="text-2xl font-extrabold text-white text-center">Nova Senha Obrigatória</h1>
            <p className="text-slate-500 text-sm font-medium mt-2 text-center">Para a sua segurança, crie uma senha forte antes de acessar o sistema pela primeira vez.</p>
          </div>

          <form onSubmit={handleForcePasswordChange} className="space-y-5">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2 ml-1">Nova Senha</label>
              <input
                type="password"
                value={newPasswordValue}
                onChange={(e) => setNewPasswordValue(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:bg-slate-900 text-white rounded-xl px-4 py-3 outline-none transition-all font-medium placeholder-slate-600"
                placeholder="Mínimo 6 caracteres"
                minLength={6}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2 ml-1">Confirmar Nova Senha</label>
              <input
                type="password"
                value={confirmPasswordValue}
                onChange={(e) => setConfirmPasswordValue(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:bg-slate-900 text-white rounded-xl px-4 py-3 outline-none transition-all font-medium placeholder-slate-600"
                placeholder="Repita a nova senha"
                minLength={6}
              />
            </div>

            {passwordChangeError && (
              <div className="bg-rose-500/10 border border-rose-500/20 text-rose-500 text-sm p-3 rounded-xl font-medium text-center">
                {passwordChangeError}
              </div>
            )}

            <div className="pt-2 flex flex-col gap-3">
              <button
                type="submit"
                disabled={isChangingPassword}
                className="w-full py-4 bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white rounded-xl font-bold transition-all flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {isChangingPassword ? 'Salvando...' : 'Salvar Nova Senha e Entrar'}
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded-xl font-bold transition-all text-sm"
              >
                Cancelar e Sair
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#020617] text-slate-100 font-sans selection:bg-indigo-500/30">
      <nav className="fixed left-0 top-0 h-full w-20 hidden md:flex flex-col items-center py-8 border-r border-slate-800/50 bg-[#020617]/50 backdrop-blur-xl z-50">
        <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center mb-12 shadow-lg shadow-indigo-600/20">
          <Zap className="text-white w-6 h-6 fill-white" />
        </div>
        <div className="flex-1 flex flex-col gap-8">
          <button className="p-3 text-indigo-500 bg-indigo-500/10 rounded-xl transition-colors"><Globe className="w-6 h-6" /></button>
          <button
            onClick={() => { setScheduleRelays([]); setScheduleGroups([]); setEditingScheduleId(null); setIsAddingSchedule(false); setShowScheduleModal(true); }}
            className="p-3 text-slate-500 hover:text-indigo-400 transition-colors"
            title="Programação Semanal"
          >
            <Calendar className="w-6 h-6" />
          </button>
          <button className="p-3 text-slate-500 hover:text-indigo-400 transition-colors"><History className="w-6 h-6" /></button>
          {userRole === 'master' && (
            <button className="p-3 text-slate-500 hover:text-indigo-400 transition-colors"><Settings className="w-6 h-6" /></button>
          )}
        </div>
      </nav>

      <main className="md:ml-20 p-6 lg:p-12 max-w-7xl mx-auto">
        <header className="flex flex-col gap-8 mb-12">
          {/* Top Row: Settings & Account */}
          <div className="flex flex-col md:flex-row flex-wrap gap-4 items-end justify-end w-full">
            <div className="flex flex-col gap-2">
              <label className="text-[10px] text-slate-500 font-bold uppercase ml-1">Sua Conta</label>
              <div className="flex items-center gap-2">
                <div className="px-4 py-2.5 rounded-2xl bg-slate-900/50 border border-slate-800 flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-400">{user.email}</span>
                  {userRole === 'master' && <span className="px-2 py-0.5 bg-indigo-500/20 text-indigo-400 rounded text-[9px] font-black uppercase">Master</span>}
                </div>
                {userRole === 'master' && (
                  <button onClick={() => setShowAdminModal(true)} className="p-2.5 bg-indigo-500/10 border border-indigo-500/30 text-indigo-400 rounded-2xl hover:bg-indigo-500 hover:text-white transition-all text-xs font-bold" title="Painel Master"><Settings className="w-4 h-4" /></button>
                )}
                <button onClick={handleSignOut} className="p-2.5 bg-rose-500/10 border border-rose-500/30 text-rose-500 rounded-2xl hover:bg-rose-500 hover:text-white transition-all text-xs font-bold">SAIR</button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <label className="text-[10px] text-slate-500 font-bold uppercase ml-1">Caixa Selecionada & Descrição</label>
              <div className="flex flex-wrap items-center gap-2">
                {userBoxes.length === 0 ? (
                  <div className="px-4 py-2.5 rounded-2xl bg-slate-900/50 border border-slate-800 text-sm font-bold text-slate-500">Nenhuma caixa vinculada</div>
                ) : (
                  <>
                    <select
                      value={deviceId}
                      onChange={(e) => {
                        setDeviceId(e.target.value);
                        setIsDeviceOnline(false);
                        setDeviceIp('...');
                      }}
                      className="px-4 py-2.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 text-sm font-bold text-indigo-400 outline-none appearance-none cursor-pointer pr-10"
                      style={{ backgroundImage: 'url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%23818cf8%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.5-12.8z%22%2F%3E%3C%2Fsvg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right 12px center', backgroundSize: '12px auto' }}
                    >
                      {userBoxes.map(box => (
                        <option key={box} value={box} className="bg-slate-900 text-white">
                          {box}{boxDescriptions[box] ? ` — ${boxDescriptions[box]}` : ''}
                        </option>
                      ))}
                    </select>
                    {deviceId && (
                      <div className="relative flex items-center">
                        <Tag className="w-3.5 h-3.5 text-slate-500 absolute left-3.5 pointer-events-none" />
                        <input
                          key={`${deviceId}-${boxDescriptions[deviceId] ?? ''}`}
                          type="text"
                          defaultValue={boxDescriptions[deviceId] ?? ''}
                          placeholder="Descrição da caixa..."
                          title="Digite uma descrição para esta caixa (salva automaticamente ao sair ou apertar Enter)"
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val !== (boxDescriptions[deviceId] ?? '')) {
                              handleSaveBoxDescription(deviceId, val);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                          className="pl-9 pr-4 py-2.5 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-slate-700 focus:border-indigo-500 focus:bg-slate-900 text-sm font-bold text-white placeholder-slate-500 outline-none transition-all w-52 sm:w-64"
                        />
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <label className="text-[10px] text-slate-500 font-bold uppercase ml-1 opacity-0">Espaçamento</label>
              <div className="flex items-center gap-3 px-5 py-3 rounded-2xl bg-slate-900/50 border border-slate-800 overflow-hidden relative">
                <Globe className="text-blue-500 w-5 h-5" />
                <div>
                  <p className="text-[10px] text-slate-500 font-bold uppercase">Endereço IP</p>
                  {userRole === 'master' || canAccessIP ? (
                    <a href={`http://${deviceIp}`} target="_blank" rel="noreferrer" className="text-lg font-bold hover:text-blue-400 transition-colors">{deviceIp}</a>
                  ) : (
                    <span className="text-lg font-bold text-slate-400">{deviceIp}</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Middle Row: Title & Status Cards */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div>
              <p className="text-indigo-500 font-bold tracking-widest uppercase text-xs mb-2">Resumo do Sistema</p>
              <h1 className="text-4xl lg:text-5xl font-extrabold tracking-tight">Smart<span className="text-indigo-500">Automation</span></h1>
            </div>

            <div className="flex flex-wrap gap-4 items-start">
              <div className="flex items-center gap-3 px-6 py-4 rounded-3xl bg-slate-900/50 border border-slate-800 overflow-hidden relative h-[76px]">
                <div className="absolute top-0 right-0 w-16 h-16 bg-orange-500/10 blur-2xl rounded-full" />
                <Thermometer className="text-orange-500 w-6 h-6" />
                <div>
                  <p className="text-[10px] text-slate-500 font-bold uppercase">Temperatura</p>
                  <p className="text-2xl font-bold">{temp}°C</p>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-3 px-6 py-3 rounded-3xl bg-slate-900/50 border border-slate-800">
                  <Wifi className={isDeviceOnline ? "text-emerald-500" : "text-rose-500"} />
                  <div>
                    <p className="text-[10px] text-slate-500 font-bold uppercase">Esp32 Status</p>
                    <p className="text-lg font-bold">{isDeviceOnline ? "Online" : "Offline"}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </header>

        {!deviceId ? (
          <div className="flex flex-col items-center justify-center py-20 bg-slate-900/20 border border-dashed border-slate-800 rounded-[3rem] text-center mt-8">
            <div className="w-20 h-20 bg-indigo-500/10 rounded-full flex items-center justify-center mb-6">
              <Zap className="w-10 h-10 text-indigo-500" />
            </div>
            <h2 className="text-2xl font-bold mb-2">Nenhuma Central Vinculada</h2>
            <p className="text-slate-500 max-w-sm">A sua conta ainda não possui nenhuma caixa vinculada. Fale com o administrador do sistema para liberar o seu acesso.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-12">
              <div className="flex flex-col sm:flex-row gap-4 mb-2">
                <button onClick={() => handleSetAll(true)} className="flex-1 py-6 rounded-3xl bg-indigo-600 text-white font-black text-xl shadow-xl shadow-indigo-600/20 hover:bg-indigo-500 active:scale-95 transition-all">Ligar Geral</button>
                <button onClick={() => handleSetAll(false)} className="flex-1 py-6 rounded-3xl bg-slate-900 text-rose-500 border border-rose-500/20 font-black text-xl hover:bg-rose-600 hover:text-white active:scale-95 transition-all">Desligar Geral</button>
              </div>
            </div>

            {/* Groups Section */}
            <div className="lg:col-span-12">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-lg font-extrabold text-white leading-tight">Grupos de Interruptores</h2>
                    <p className="text-xs text-slate-500 font-medium">Acione ou programe vários interruptores juntos</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={openCreateGroupModal}
                  className="px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-indigo-600/20 transition-all flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Novo Grupo
                </button>
              </div>

              {groups.length === 0 ? (
                <div className="p-6 rounded-3xl bg-slate-900/30 border border-dashed border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-3 text-slate-400">
                    <Layers className="w-5 h-5 text-slate-600 shrink-0" />
                    <p className="text-sm font-medium">
                      Nenhum grupo criado para <span className="text-indigo-400 font-bold">{deviceId}</span>. Crie um grupo para ligar, desligar ou programar vários interruptores com um clique.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openCreateGroupModal}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-indigo-600 text-slate-200 hover:text-white text-xs font-bold uppercase transition-all shrink-0"
                  >
                    + Criar Primeiro Grupo
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  <AnimatePresence>
                    {groups.map((group) => (
                      <GroupCard
                        key={group.id}
                        group={group}
                        relays={relays}
                        onToggleGroup={handleToggleGroup}
                        onRenameGroup={handleRenameGroup}
                        onEditGroup={openEditGroupModal}
                        onDeleteGroup={handleDeleteGroup}
                        isLoading={loadingGroupId === group.id}
                        activeTimer={activeGroupTimers[group.id]}
                        onStartTimer={startGroupTimer}
                        onCancelTimer={cancelGroupTimer}
                        onOpenSchedule={(grp) => {
                          setSelectedRelayForNewSchedule(null);
                          setEditingScheduleId(null);
                          setScheduleRelays([]);
                          setScheduleGroups([grp.id]);
                          setScheduleLabel(`Agendar ${grp.name}`);
                          setScheduleTime('18:00');
                          setScheduleAction('on');
                          setScheduleDays([1, 2, 3, 4, 5]);
                          setIsAddingSchedule(true);
                          setShowScheduleModal(true);
                        }}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              )}
            </div>

            <div className="lg:col-span-12">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-extrabold text-white">Interruptores Individuais</h2>
                <button
                  type="button"
                  onClick={() => {
                    setScheduleRelays([]);
                    setScheduleGroups([]);
                    setEditingScheduleId(null);
                    setIsAddingSchedule(false);
                    setShowScheduleModal(true);
                  }}
                  className="md:hidden px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-indigo-400 text-xs font-bold flex items-center gap-1.5"
                >
                  <Calendar className="w-4 h-4" /> Programações
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                <AnimatePresence>
                  {relays.map((relay) => (
                    <RelayCard
                      key={relay.id}
                      id={relay.id}
                      label={relay.label}
                      isOn={relay.is_on}
                      onToggle={handleToggle}
                      onRename={handleRename}
                      isLoading={loadingRelayId === relay.id}
                      activeTimer={activeTimers[relay.id]}
                      onStartTimer={startTimer}
                      onCancelTimer={cancelTimer}
                      onOpenSchedule={(relayId) => {
                        setSelectedRelayForNewSchedule(relayId);
                        setEditingScheduleId(null);
                        setScheduleRelays([relayId]);
                        setScheduleGroups([]);
                        setScheduleLabel(`Agendar Relé ${relayId}`);
                        setScheduleTime('18:00');
                        setScheduleAction('on');
                        setScheduleDays([1, 2, 3, 4, 5]);
                        setIsAddingSchedule(true);
                        setShowScheduleModal(true);
                      }}
                    />
                  ))}
                </AnimatePresence>
              </div>
            </div>
          </div>
        )}

        <footer className="mt-24 pt-8 border-t border-slate-800 text-slate-600 text-sm flex flex-col md:flex-row justify-between gap-4">
          <p>© 2026 SmartAutomation Control Panel</p>
          <div className="flex gap-8">
            <span className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-indigo-500" /> HiveMQ Broker: connected</span>
            <span className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-emerald-500" /> Firestore Realtime: standby</span>
          </div>
        </footer>
      </main>

      <AnimatePresence>
        {showScheduleModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center z-50 p-4">
            <motion.div initial={{ scale: 0.95, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 20 }} className="bg-slate-900 border border-slate-800 rounded-3xl p-6 w-full max-w-2xl shadow-2xl overflow-hidden max-h-[85vh] flex flex-col relative">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-4">
                <div className="flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-indigo-500" />
                  <h2 className="text-xl font-bold text-white">Programação Semanal</h2>
                </div>
                <button onClick={() => setShowScheduleModal(false)} className="p-1.5 rounded-lg text-slate-500 hover:text-white hover:bg-slate-800 transition"><X className="w-5 h-5" /></button>
              </div>
              <div className="flex-1 overflow-y-auto pr-1">
                {isAddingSchedule ? (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-400 mb-1.5">Nome da Programação</label>
                      <input type="text" value={scheduleLabel} onChange={(e) => setScheduleLabel(e.target.value)} placeholder="Ex: Ligar Jardim" className="w-full bg-slate-800/50 border border-slate-700 focus:border-indigo-500 focus:bg-slate-800 focus:outline-none rounded-xl px-4 py-3 text-sm text-white font-medium transition-all shadow-inner" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-400 mb-1.5">Ação</label>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => setScheduleAction('on')} className={`flex-1 py-2.5 rounded-xl font-bold text-sm border transition flex items-center justify-center gap-1.5 shadow-sm ${scheduleAction === 'on' ? 'bg-emerald-600/20 border-emerald-500 text-emerald-400 shadow-emerald-500/10' : 'bg-slate-800/40 border-slate-700 text-slate-400 hover:bg-slate-800'}`}><Power className="w-4 h-4" /> Ligar</button>
                          <button type="button" onClick={() => setScheduleAction('off')} className={`flex-1 py-2.5 rounded-xl font-bold text-sm border transition flex items-center justify-center gap-1.5 shadow-sm ${scheduleAction === 'off' ? 'bg-rose-600/20 border-rose-500 text-rose-400 shadow-rose-500/10' : 'bg-slate-800/40 border-slate-700 text-slate-400 hover:bg-slate-800'}`}><Power className="w-4 h-4" /> Desligar</button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-400 mb-1.5">Horário</label>
                        <input type="time" value={scheduleTime} onChange={(e) => setScheduleTime(e.target.value)} className="w-full bg-slate-800/50 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white font-mono font-bold focus:border-indigo-500 focus:bg-slate-800 transition-all shadow-inner outline-none" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-400 mb-2">Dias da Semana</label>
                      <div className="flex justify-between gap-1">
                        {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((day, idx) => (
                          <button key={idx} type="button" onClick={() => setScheduleDays(prev => prev.includes(idx) ? prev.filter(d => d !== idx) : [...prev, idx])} className={`w-10 h-10 rounded-xl font-extrabold text-xs border transition-all shadow-sm ${scheduleDays.includes(idx) ? 'bg-indigo-500 border-indigo-400 text-white shadow-indigo-500/20' : 'bg-slate-800/50 border-slate-700 text-slate-400 hover:bg-slate-700 hover:text-white'}`}>{day}</button>
                        ))}
                      </div>
                    </div>
                    {groups.length > 0 && (
                      <div>
                        <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-400 mb-2 flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-indigo-400" /> Grupos Vinculados
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {groups.map((grp) => {
                            const selected = scheduleGroups.includes(grp.id);
                            return (
                              <button
                                key={grp.id}
                                type="button"
                                onClick={() =>
                                  setScheduleGroups((prev) =>
                                    prev.includes(grp.id) ? prev.filter((g) => g !== grp.id) : [...prev, grp.id]
                                  )
                                }
                                className={`p-3 rounded-xl border text-left transition-all shadow-sm ${
                                  selected
                                    ? 'bg-indigo-500/20 border-indigo-500 text-white shadow-indigo-500/10'
                                    : 'bg-slate-800/40 border-slate-700 text-slate-400 hover:bg-slate-800 hover:text-slate-300'
                                }`}
                              >
                                <span className="text-xs font-extrabold truncate block">{grp.name}</span>
                                <span className="text-[10px] font-mono text-slate-400 block mt-0.5">
                                  Interruptores: {grp.relayIds.map((r) => `#${String(r).padStart(2, '0')}`).join(', ')}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-400 mb-2">Interruptores Individuais</label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {relays.map((relay) => (
                          <button key={relay.id} type="button" onClick={() => setScheduleRelays(prev => prev.includes(relay.id) ? prev.filter(r => r !== relay.id) : [...prev, relay.id])} className={`p-3 rounded-xl border text-left transition-all shadow-sm ${scheduleRelays.includes(relay.id) ? 'bg-indigo-500/20 border-indigo-500 text-white shadow-indigo-500/10' : 'bg-slate-800/40 border-slate-700 text-slate-400 hover:bg-slate-800 hover:text-slate-300'}`}>
                            <span className="text-[10px] font-mono font-bold text-slate-500 block mb-0.5">#{String(relay.id).padStart(2, '0')}</span>
                            <span className="text-xs font-extrabold truncate block">{relay.label === '...' ? `Relé ${relay.id}` : relay.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex gap-3 pt-5 border-t border-slate-800">
                      <button type="button" onClick={() => setIsAddingSchedule(false)} className="flex-1 py-3 bg-slate-800 border border-slate-700 hover:bg-slate-700 hover:text-white text-slate-300 transition-all rounded-2xl text-xs font-extrabold uppercase">Voltar</button>
                      <button type="button" onClick={async () => {
                        if (scheduleDays.length === 0) {
                          alert('Selecione pelo menos um dia da semana.');
                          return;
                        }
                        if (scheduleRelays.length === 0 && scheduleGroups.length === 0) {
                          alert('Selecione pelo menos um grupo ou interruptor.');
                          return;
                        }
                        const sched = {
                          label: scheduleLabel.trim() || 'Programação',
                          time: scheduleTime,
                          action: scheduleAction,
                          days: scheduleDays,
                          relayIds: scheduleRelays,
                          groupIds: scheduleGroups,
                          enabled: true
                        };
                        await handleSaveSchedule(editingScheduleId ? { ...sched, id: editingScheduleId } : sched);
                        setIsAddingSchedule(false);
                      }} className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl text-xs font-bold uppercase flex items-center justify-center gap-1.5"><Check className="w-4 h-4" /> Salvar</button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {schedules.map((schedule) => {
                      const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
                      const linkedGroups = (schedule.groupIds || [])
                        .map((gid) => groups.find((g) => g.id === gid))
                        .filter((g): g is RelayGroup => Boolean(g));
                      return (
                        <div key={schedule.id} className="p-4 bg-slate-950/60 border border-slate-800 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded ${schedule.action === 'on' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'}`}>
                                {schedule.action === 'on' ? 'Ligar' : 'Desligar'}
                              </span>
                              <span className="text-xs font-mono font-bold text-indigo-400">{schedule.time}</span>
                              <h4 className="text-sm font-bold text-white">{schedule.label}</h4>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span className="text-slate-500 font-bold">
                                {(schedule.days || []).map((d) => dayNames[d]).join(', ')}
                              </span>
                              {linkedGroups.map((g) => (
                                <span key={g.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 font-bold">
                                  <Layers className="w-2.5 h-2.5" /> {g.name}
                                </span>
                              ))}
                              {(schedule.relayIds || []).map((rid) => (
                                <span key={rid} className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 font-mono font-bold">
                                  #{String(rid).padStart(2, '0')}
                                </span>
                              ))}
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <input type="checkbox" checked={schedule.enabled} onChange={() => handleToggleSchedule(schedule.id, !schedule.enabled)} className="cursor-pointer" />
                            <button onClick={() => {
                              setEditingScheduleId(schedule.id);
                              setScheduleLabel(schedule.label);
                              setScheduleTime(schedule.time);
                              setScheduleAction(schedule.action);
                              setScheduleDays(schedule.days || []);
                              setScheduleRelays(schedule.relayIds || []);
                              setScheduleGroups(schedule.groupIds || []);
                              setIsAddingSchedule(true);
                            }} className="text-xs font-bold text-slate-400 hover:text-white">Editar</button>
                            <button onClick={() => handleDeleteSchedule(schedule.id)} className="text-rose-500"><Trash2 className="w-4 h-4" /></button>
                          </div>
                        </div>
                      );
                    })}
                    {schedules.length === 0 && (
                      <p className="text-center text-slate-500 text-sm py-6">Nenhuma programação cadastrada para esta caixa.</p>
                    )}
                    <button onClick={() => {
                      setEditingScheduleId(null);
                      setScheduleLabel('');
                      setScheduleTime('18:00');
                      setScheduleAction('on');
                      setScheduleDays([1, 2, 3, 4, 5]);
                      setScheduleRelays([]);
                      setScheduleGroups([]);
                      setIsAddingSchedule(true);
                    }} className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 transition rounded-2xl text-xs font-bold uppercase text-white"><Plus className="w-4 h-4 inline" /> Criar Novo</button>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Group Create/Edit Modal */}
      <AnimatePresence>
        {showGroupModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center z-50 p-4">
            <motion.div initial={{ scale: 0.95, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 20 }} className="bg-slate-900 border border-slate-800 rounded-3xl p-6 w-full max-w-xl shadow-2xl overflow-hidden max-h-[85vh] flex flex-col relative">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-400">
                    <Layers className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-white">
                      {editingGroupId ? 'Editar Grupo' : 'Novo Grupo'}
                    </h2>
                    <p className="text-[11px] text-slate-400 font-medium">
                      Caixa: {deviceId}{boxDescriptions[deviceId] ? ` — ${boxDescriptions[deviceId]}` : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGroupModal(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-white hover:bg-slate-800 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-5 pr-1">
                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-400 mb-1.5">
                    Nome do Grupo
                  </label>
                  <input
                    type="text"
                    value={groupNameInput}
                    onChange={(e) => setGroupNameInput(e.target.value)}
                    placeholder="Ex: Grupo 01 - Iluminação Externa"
                    className="w-full bg-slate-800/50 border border-slate-700 focus:border-indigo-500 focus:bg-slate-800 focus:outline-none rounded-xl px-4 py-3 text-sm text-white font-bold transition-all shadow-inner"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-400">
                      Selecione os Interruptores ({groupRelaysInput.length} selecionados)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setGroupRelaysInput((prev) =>
                          prev.length === relays.length ? [] : relays.map((r) => r.id)
                        )
                      }
                      className="text-[11px] font-bold text-indigo-400 hover:text-indigo-300 transition-colors"
                    >
                      {groupRelaysInput.length === relays.length ? 'Desmarcar todos' : 'Selecionar todos'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {relays.map((relay) => {
                      const isSelected = groupRelaysInput.includes(relay.id);
                      return (
                        <button
                          key={relay.id}
                          type="button"
                          onClick={() =>
                            setGroupRelaysInput((prev) =>
                              prev.includes(relay.id)
                                ? prev.filter((id) => id !== relay.id)
                                : [...prev, relay.id]
                            )
                          }
                          className={`p-3 rounded-xl border text-left transition-all relative ${
                            isSelected
                              ? 'bg-indigo-500/20 border-indigo-500 text-white shadow-sm shadow-indigo-500/15'
                              : 'bg-slate-800/40 border-slate-700 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] font-mono font-bold text-slate-400">
                              #{String(relay.id).padStart(2, '0')}
                            </span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                          </div>
                          <span className="text-xs font-extrabold truncate block">
                            {relay.label === '...' ? `Interruptor ${relay.id}` : relay.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex gap-3 pt-5 mt-5 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowGroupModal(false)}
                  className="flex-1 py-3 bg-slate-800 border border-slate-700 hover:bg-slate-700 hover:text-white text-slate-300 transition-all rounded-2xl text-xs font-extrabold uppercase"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isSavingGroup}
                  onClick={handleSaveGroup}
                  className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-2xl text-xs font-bold uppercase flex items-center justify-center gap-1.5 transition-all"
                >
                  <Check className="w-4 h-4" /> {isSavingGroup ? 'Salvando...' : 'Salvar Grupo'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAdminModal && userRole === 'master' && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-50 p-4">
            <motion.div initial={{ scale: 0.95, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 20 }} className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-5xl shadow-2xl overflow-hidden max-h-[95vh] flex flex-col relative">
              <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4 bg-slate-900/50">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-500/20 flex items-center justify-center text-indigo-400">
                    <Settings className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-white">Painel Master</h2>
                    <p className="text-xs text-slate-500 font-bold uppercase">Gestão de Clientes e Caixas</p>
                  </div>
                </div>
                <button onClick={() => setShowAdminModal(false)} className="p-2 rounded-xl text-slate-500 hover:text-white hover:bg-slate-800 transition"><X className="w-6 h-6" /></button>
              </div>
              <div className="flex-1 overflow-y-auto p-6">
                <div className="mb-6 bg-slate-800/30 border border-slate-800 rounded-2xl p-5">
                  <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2"><Plus className="w-4 h-4 text-emerald-500" /> Adicionar Novo Cliente</h3>

                  <form onSubmit={handleCreateClient} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                    <div className="md:col-span-4">
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2 ml-1">E-mail do Cliente</label>
                      <input
                        type="email"
                        value={newClientEmail}
                        onChange={(e) => setNewClientEmail(e.target.value)}
                        required
                        className="w-full bg-slate-900 border border-slate-700 focus:border-indigo-500 focus:bg-slate-800 text-white rounded-xl px-4 py-2.5 outline-none transition-all text-sm font-medium"
                        placeholder="cliente@email.com"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2 ml-1">Senha Padrão</label>
                      <input
                        type="text"
                        value={newClientPassword}
                        onChange={(e) => setNewClientPassword(e.target.value)}
                        required
                        className="w-full bg-slate-900 border border-slate-700 focus:border-indigo-500 focus:bg-slate-800 text-white rounded-xl px-4 py-2.5 outline-none transition-all text-sm font-medium"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2 ml-1">Caixas (Separe com vírgula)</label>
                      <input
                        type="text"
                        value={newClientBoxes}
                        onChange={(e) => setNewClientBoxes(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 focus:border-indigo-500 focus:bg-slate-800 text-white rounded-xl px-4 py-2.5 outline-none transition-all text-sm font-medium"
                        placeholder="Ex: Cx-0002, Cx-0003"
                      />
                    </div>
                    <div className="md:col-span-12 flex items-center gap-2 mt-2">
                      <input 
                        type="checkbox" 
                        id="canAccessIP"
                        checked={newClientCanAccessIP}
                        onChange={(e) => setNewClientCanAccessIP(e.target.checked)}
                        className="w-4 h-4 cursor-pointer accent-indigo-500"
                      />
                      <label htmlFor="canAccessIP" className="text-xs font-bold text-slate-400 cursor-pointer">
                        Permitir Acesso ao IP (Painel Offline)
                      </label>
                    </div>
                    <div className="md:col-span-2">
                      <button
                        type="submit"
                        disabled={isCreatingClient}
                        className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white rounded-xl font-bold transition-all text-xs flex items-center justify-center disabled:opacity-50"
                      >
                        {isCreatingClient ? 'Criando...' : 'Cadastrar'}
                      </button>
                    </div>
                  </form>
                  {createClientStatus && (
                    <div className={`mt-4 p-3 rounded-xl text-sm font-medium text-center ${createClientStatus.type === 'success' ? 'bg-emerald-500/10 text-emerald-500' : 'bg-rose-500/10 text-rose-500'}`}>
                      {createClientStatus.msg}
                    </div>
                  )}
                </div>

                <h3 className="text-sm font-bold text-slate-400 mb-4 px-2 uppercase tracking-widest">Base de Clientes</h3>
                <div className="space-y-4">
                  {allUsers.map((u) => (
                    <div key={u.id} className="bg-slate-950 border border-slate-800 rounded-2xl p-5 flex flex-col md:flex-row gap-4 items-start md:items-center justify-between">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-bold text-white">{u.id}</span>
                          <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded ${u.role === 'master' ? 'bg-indigo-500/20 text-indigo-400' : 'bg-emerald-500/10 text-emerald-400'}`}>{u.role}</span>
                          {u.role !== 'master' && (
                            <button
                              onClick={() => setDoc(doc(db, 'users', u.id), { canAccessIP: !u.canAccessIP }, { merge: true })}
                              className={`text-[9px] font-black uppercase px-2 py-0.5 rounded ml-2 cursor-pointer transition-colors ${u.canAccessIP ? 'bg-blue-500/20 text-blue-400 hover:bg-blue-500/30' : 'bg-slate-800 text-slate-500 hover:bg-slate-700'}`}
                              title="Permitir/Bloquear acesso local por IP"
                            >
                              IP: {u.canAccessIP ? 'LIBERADO' : 'BLOQUEADO'}
                            </button>
                          )}
                          {u.role !== 'master' && (
                            <>
                              <button
                                onClick={async () => {
                                  if (window.confirm(`Deseja resetar a senha de ${u.id} para 123456?`)) {
                                    try {
                                      const res = await fetch('/api/admin/reset-password', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({ email: u.id })
                                      });
                                      if (!res.ok) {
                                        const errData = await res.json();
                                        alert("Erro ao resetar senha: " + errData.error);
                                      } else {
                                        alert("Senha resetada para 123456 com sucesso!");
                                      }
                                    } catch (error) {
                                      alert("Erro de comunicação com o servidor.");
                                    }
                                  }
                                }}
                                className="p-1 rounded-md text-amber-500 hover:bg-amber-500/10 transition-colors ml-2"
                                title="Resetar Senha"
                              >
                                <Key className="w-4 h-4" />
                              </button>
                              <button
                                onClick={async () => {
                                  if (window.confirm(`Deseja realmente excluir o cliente ${u.id}?`)) {
                                    try {
                                      // Chama a API que apagará do Auth e do Firestore
                                      const res = await fetch('/api/admin/delete-user', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({ email: u.id })
                                      });
                                      if (!res.ok) {
                                        const errData = await res.json();
                                        alert("Erro ao excluir usuário: " + errData.error);
                                      } else {
                                        alert("Cliente excluído completamente com sucesso!");
                                      }
                                    } catch (error) {
                                      alert("Erro de comunicação com o servidor.");
                                    }
                                  }
                                }}
                                className="p-1 rounded-md text-rose-500 hover:bg-rose-500/10 transition-colors ml-1"
                                title="Excluir Cliente"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 font-medium">Caixas vinculadas: {u.boxes?.length || 0}</p>
                      </div>
                      <div className="flex-1 w-full md:w-auto">
                        <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2">Vincular Nova Caixa</label>
                        <div className="flex flex-wrap gap-2 mb-2">
                          {u.boxes?.map((box: string) => (
                            <span key={box} className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg text-xs font-bold flex items-center gap-2">
                              {box}
                              <button
                                onClick={() => {
                                  const newBoxes = u.boxes.filter((b: string) => b !== box);
                                  setDoc(doc(db, 'users', u.id), { boxes: newBoxes }, { merge: true });
                                }}
                                className="text-rose-500 hover:text-rose-400"><X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                        <form
                          className="flex gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const form = e.currentTarget;
                            const input = form.elements.namedItem('boxInput') as HTMLInputElement;
                            const val = input.value.trim();
                            if (val) {
                              const currentBoxes = u.boxes || [];
                              if (!currentBoxes.includes(val)) {
                                setDoc(doc(db, 'users', u.id), { boxes: [...currentBoxes, val] }, { merge: true });
                              }
                              input.value = '';
                            }
                          }}
                        >
                          <input
                            name="boxInput"
                            type="text"
                            placeholder="Ex: Cx-0002"
                            className="flex-1 min-w-0 bg-slate-900 border border-slate-800 focus:border-indigo-500 focus:bg-slate-800 text-white rounded-xl px-4 py-2.5 outline-none transition-all text-sm font-medium"
                          />
                          <button type="submit" className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs uppercase transition-all shadow-lg shadow-indigo-600/20">
                            Vincular
                          </button>
                        </form>
                      </div>
                    </div>
                  ))}
                  {allUsers.length === 0 && <p className="text-center text-slate-500 py-8">Nenhum cliente cadastrado ainda.</p>}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
