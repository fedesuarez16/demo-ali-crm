'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useChats } from '../../hooks/useChats';
import { getLeadsByPhones, updateLead, searchLeads } from '../services/leadService';
import { getNombresCampanasActivas } from '../services/pautasService';
import { Skeleton } from '../../components/ui/skeleton';

// Preload con la misma forma que un ítem de la lista (mismo estilo que /leads)
const ChatListSkeleton = ({ rows = 10 }) => (
  <div className="flex flex-col h-full" aria-busy="true" aria-label="Cargando chats">
    <div className="p-4 border-b border-gray-200">
      <Skeleton className="h-9 w-full rounded-lg" />
    </div>
    <div className="flex-1 overflow-hidden p-2 space-y-0.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex gap-3 rounded-lg px-3 py-2.5 bg-white">
          <Skeleton className="w-10 h-10 rounded-full flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-9" />
            </div>
            <Skeleton className="mt-1.5 h-3 w-4/5" />
            <div className="mt-2 flex items-center gap-1">
              <Skeleton className="h-4 w-24 rounded" />
              <Skeleton className="h-4 w-8 rounded" />
            </div>
          </div>
        </div>
      ))}
    </div>
  </div>
);

const getInitials = (name) => {
  const words = (name || '').trim().split(/\s+/).filter(word => /\p{L}/u.test(word));
  if (words.length === 0) return null;
  return (words[0][0] + (words[1]?.[0] || '')).toUpperCase();
};

// Foto de perfil del contacto (Chatwoot thumbnail). Si no hay o falla, iniciales; si no hay nombre, ícono de WhatsApp.
const ChatAvatar = ({ url, name, isRead }) => {
  const [failed, setFailed] = useState(false);

  if (url && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-10 h-10 rounded-full object-cover flex-shrink-0 bg-gray-100"
      />
    );
  }

  const initials = getInitials(name);
  return (
    <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 text-white text-sm font-semibold ${
      !isRead ? 'bg-blue-500' : 'bg-green-500'
    }`}>
      {initials || (
        <svg className="w-3.5 h-3.5 text-white" fill="currentColor" viewBox="0 0 24 24">
          <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/>
        </svg>
      )}
    </div>
  );
};

const ChatList = ({ onSelectChat, selectedChat, targetPhoneNumber }) => {
  // Obtener chats sin filtrar por agente (mostrar todas las conversaciones)
  const { chats, loading, loadingMore, error, refreshChats, loadMoreChats, pagination } = useChats(null);
  
  // Estado para almacenar los leads y su relación con los chats
  const [leadsMap, setLeadsMap] = useState({});
  const [isLoadingLeads, setIsLoadingLeads] = useState(false);

  // Campañas activas (/campanas-activas): opciones para etiquetar un lead a mano
  const [campanasActivas, setCampanasActivas] = useState([]);
  useEffect(() => {
    getNombresCampanasActivas().then(setCampanasActivas);
  }, []);
  
  // Estado para la búsqueda
  const [searchQuery, setSearchQuery] = useState('');
  const [searchedLeads, setSearchedLeads] = useState([]);
  const [isSearchingLeads, setIsSearchingLeads] = useState(false);
  
  // Estado para rastrear qué chats han sido leídos (usando localStorage para persistencia)
  // Guardamos el timestamp del último mensaje visto para detectar nuevos mensajes
  const [readChats, setReadChats] = useState(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('readChats');
      return stored ? JSON.parse(stored) : {};
    }
    return {};
  });
  
  // Guardar en localStorage cuando cambie readChats
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('readChats', JSON.stringify(readChats));
    }
  }, [readChats]);
  
  // Obtener el timestamp del último mensaje de un chat
  const getLastMessageTimestamp = (chat) => {
    if (chat.last_non_activity_message?.created_at) {
      const timestamp = chat.last_non_activity_message.created_at;
      // Chatwoot puede enviar timestamps en segundos o milisegundos
      return timestamp > 1000000000000 ? timestamp : timestamp * 1000;
    }
    if (chat.updated_at) {
      const timestamp = chat.updated_at;
      return timestamp > 1000000000000 ? timestamp : timestamp * 1000;
    }
    if (chat.created_at?.Date) {
      const timestamp = chat.created_at.Date;
      return timestamp > 1000000000000 ? timestamp : timestamp * 1000;
    }
    return 0;
  };
  
  // Marcar un chat como leído manualmente (override de la lógica automática)
  const markAsRead = (chatId, lastMessageTimestamp = null) => {
    setReadChats(prev => {
      const chat = chats.find(c => c.id === chatId);
      const timestamp = lastMessageTimestamp || getLastMessageTimestamp(chat);
      return {
        ...prev,
        [chatId]: {
          read: true,
          lastSeenTimestamp: timestamp,
          manualOverride: true // Marcar como override manual
        }
      };
    });
  };
  
  // Marcar un chat como no leído manualmente (override de la lógica automática)
  const markAsUnread = (chatId) => {
    setReadChats(prev => {
      return {
        ...prev,
        [chatId]: {
          read: false,
          manualOverride: false // Marcar como override manual
        }
      };
    });
  };
  
  // Remover el marcado manual y volver a la lógica automática
  const removeManualOverride = (chatId) => {
    setReadChats(prev => {
      const newRead = { ...prev };
      delete newRead[chatId];
      return newRead;
    });
  };
  
  // Verificar si el último mensaje fue enviado por el agente
  const isLastMessageFromAgent = (chat) => {
    const lastMessage = chat.last_non_activity_message;
    
    if (!lastMessage) {
      // Si no hay mensaje, considerar como no leído (el contacto no ha enviado nada)
      return false;
    }
    
    // Verificar si el mensaje fue enviado por el agente/usuario
    // En Chatwoot:
    // - message_type === 1 = mensaje saliente (del agente)
    // - message_type === 0 = mensaje entrante (del contacto)
    // - sender_type === 'User' = enviado por el agente/usuario
    // - sender_type === 'Contact' = enviado por el contacto
    const isOutgoing = lastMessage.message_type === 1 || lastMessage.sender_type === 'User';
    
    return isOutgoing;
  };

  // Verificar si un chat está leído basándose en si el agente contestó
  // La lógica es: si el agente contestó (último mensaje es del agente) → leído
  // Si el agente NO contestó (último mensaje es del contacto) → no leído
  const isChatRead = (chat) => {
    // Verificar si hay un marcado manual (para permitir override si es necesario)
    const chatReadData = readChats[chat.id];
    if (chatReadData && chatReadData.manualOverride !== undefined) {
      return chatReadData.manualOverride;
    }
    
    // Lógica automática: si el último mensaje fue enviado por el agente, el chat está "leído"
    // Si el último mensaje fue enviado por el contacto, el chat está "no leído"
    return isLastMessageFromAgent(chat);
  };
  
  // Manejar selección de chat y marcarlo como leído
  const handleChatSelect = (chat) => {
    if (onSelectChat) {
      onSelectChat(chat);
    }
    // Marcar como leído cuando se selecciona, guardando el timestamp del último mensaje
    const lastMessageTimestamp = getLastMessageTimestamp(chat);
    markAsRead(chat.id, lastMessageTimestamp);
  };
  
  // Efecto para marcar el chat seleccionado como leído cuando se abre
  useEffect(() => {
    if (selectedChat?.id) {
      const lastMessageTimestamp = getLastMessageTimestamp(selectedChat);
      markAsRead(selectedChat.id, lastMessageTimestamp);
    }
  }, [selectedChat?.id]);
  
  // Nota: Ya no necesitamos un efecto para detectar nuevos mensajes automáticamente
  // porque la lógica de lectura ahora es automática basada en quién envió el último mensaje
  // Si el agente contestó → leído, si el contacto envió → no leído

  // Función para obtener el nombre del contacto
  // meta.sender es siempre el contacto de la conversación. El sender del último
  // mensaje solo sirve si es entrante (message_type 0): si contestó el bot o un
  // agente, ese sender es Maga / el agente, no el lead.
  const getContactName = (chat) => {
    const valid = (name) => {
      const n = typeof name === 'string' ? name.trim() : '';
      return n.length > 2 ? n : null;
    };
    const lastMessage = chat.last_non_activity_message;
    const incomingSender = lastMessage?.message_type === 0 ? lastMessage.sender?.name : null;

    return valid(chat.meta?.sender?.name) || valid(chat.contact?.name) || valid(incomingSender);
  };

  // Función para obtener el número de teléfono del contacto
  const getContactPhone = (chat) => {
    const sender = chat.last_non_activity_message?.sender;
    const contact = chat.contact;
    
    // Priorizar campos enriquecidos
    if (chat.enriched_phone_number) {
      return chat.enriched_phone_number;
    }
    
    if (chat.enriched_phone_raw) {
      return chat.enriched_phone_raw;
    }
    
    // Buscar en sender
    if (sender?.phone_number) {
      return sender.phone_number;
    }
    
    // Buscar en contact
    if (contact?.phone_number) {
      return contact.phone_number;
    }
    
    // Buscar en meta.sender
    if (chat.meta?.sender?.phone_number || chat.meta?.sender?.phone) {
      return chat.meta.sender.phone_number || chat.meta.sender.phone;
    }
    
    // Buscar en additional_attributes
    if (chat.additional_attributes?.phone_number || chat.additional_attributes?.phone) {
      return chat.additional_attributes.phone_number || chat.additional_attributes.phone;
    }
    
    return null;
  };

  // Función para obtener el nombre o número del contacto (para compatibilidad)
  const getContactInfo = (chat) => {
    const name = getContactName(chat);
    const phone = getContactPhone(chat);
    
    // Si hay nombre, mostrar nombre
    if (name) {
      return name;
    }
    
    // Si hay teléfono, mostrar teléfono
    if (phone) {
      return phone;
    }
    
    // Último recurso
    return `Chat ${chat.id}`;
  };

  // Función para extraer el número de teléfono del chat para comparación
  const getChatPhoneNumber = (chat) => {
    // 1. PRIMERO: Usar campos enriquecidos de la API si existen
    if (chat.enriched_phone_number) {
      return chat.enriched_phone_number;
    }

    if (chat.enriched_identifier) {
      return chat.enriched_identifier;
    }

    if (chat.enriched_phone_raw) {
      return chat.enriched_phone_raw;
    }

    if (Array.isArray(chat.enriched_phone_candidates)) {
      const candidate = chat.enriched_phone_candidates.find(Boolean);
      if (candidate) return candidate;
    }

    // 2. Intentar múltiples fuentes de datos (fallback)
    const sender = chat.last_non_activity_message?.sender;
    const contact = chat.contact;
    
    // 3. Buscar en sender phone_number
    if (sender?.phone_number) {
      return sender.phone_number;
    }
    
    // 4. Buscar en sender identifier (puede ser JID)
    if (sender?.identifier) {
      return sender.identifier;
    }
    
    // 5. Buscar en contact phone_number
    if (contact?.phone_number) {
      return contact.phone_number;
    }
    
    // 6. Buscar en contact identifier
    if (contact?.identifier) {
      return contact.identifier;
    }
    
    // 7. Buscar en meta.sender (Chatwoot puede guardar info aquí)
    if (chat.meta?.sender?.phone_number || chat.meta?.sender?.phone) {
      return chat.meta.sender.phone_number || chat.meta.sender.phone;
    }

    if (chat.meta?.sender?.identifier) {
      return chat.meta.sender.identifier;
    }

    // 8. Buscar en additional_attributes
    if (chat.additional_attributes?.phone_number || chat.additional_attributes?.phone) {
      return chat.additional_attributes.phone_number || chat.additional_attributes.phone;
    }

    if (chat.additional_attributes?.wa_id) {
      return chat.additional_attributes.wa_id;
    }

    // 9. Buscar en source_id (formato WAID:numero)
    if (chat.last_non_activity_message?.source_id) {
      return chat.last_non_activity_message.source_id;
    }

    // 10. Buscar en contact_inbox
    if (chat.contact_inbox?.source_id) {
      return chat.contact_inbox.source_id;
    }
    
    return null;
  };

  // Función para normalizar números de teléfono (más robusta)
  const normalizePhoneNumber = (phone) => {
    if (!phone) return '';
    
    // Remover @s.whatsapp.net si existe
    let normalized = phone.replace('@s.whatsapp.net', '');
    
    // Remover prefijos comunes
    normalized = normalized.replace(/^WAID:/, '');
    normalized = normalized.replace(/^whatsapp:/, '');
    
    // Remover todo lo que no sean números y el símbolo +
    normalized = normalized.replace(/[^\d+]/g, '');
    
    // Remover + al inicio para comparación consistente
    normalized = normalized.replace(/^\+/, '');
    
    return normalized;
  };
  
  // Función para comparar números de teléfono (más flexible)
  const comparePhoneNumbers = (phone1, phone2) => {
    if (!phone1 || !phone2) return false;
    
    const normalized1 = normalizePhoneNumber(phone1);
    const normalized2 = normalizePhoneNumber(phone2);
    
    // Comparación exacta
    if (normalized1 === normalized2) return true;
    
    // Comparación por últimos dígitos (útil para números con/sin código de país)
    const minLength = Math.min(normalized1.length, normalized2.length);
    if (minLength >= 8) {
      // Comparar últimos 8-10 dígitos
      const lastDigits1 = normalized1.slice(-Math.min(10, normalized1.length));
      const lastDigits2 = normalized2.slice(-Math.min(10, normalized2.length));
      if (lastDigits1 === lastDigits2) return true;
    }
    
    // Comparación por inclusión (uno contiene al otro)
    if (normalized1.includes(normalized2) || normalized2.includes(normalized1)) {
      return true;
    }
    
    return false;
  };

  // Estado para rastrear si ya se buscó el targetPhoneNumber via API server-side
  const [targetPhoneSearched, setTargetPhoneSearched] = useState(false);
  const [isSearchingTarget, setIsSearchingTarget] = useState(false);
  // Chat encontrado via búsqueda server-side que no estaba en los chats pre-cargados
  const [serverFoundChat, setServerFoundChat] = useState(null);

  // Helper: buscar un chat por número en una lista de chats
  const findChatByPhone = (chatsList, normalizedTarget) => {
    return chatsList.find(chat => {
      const chatPhone = getChatPhoneNumber(chat);
      if (!chatPhone) return false;
      
      const normalizedChatPhone = normalizePhoneNumber(chatPhone);
      
      if (normalizedChatPhone === normalizedTarget) return true;
      
      const minLength = Math.min(normalizedChatPhone.length, normalizedTarget.length);
      if (minLength >= 8) {
        const lastDigits1 = normalizedChatPhone.slice(-Math.min(10, normalizedChatPhone.length));
        const lastDigits2 = normalizedTarget.slice(-Math.min(10, normalizedTarget.length));
        if (lastDigits1 === lastDigits2) return true;
      }
      
      if (normalizedChatPhone.includes(normalizedTarget) || normalizedTarget.includes(normalizedChatPhone)) return true;
      
      return false;
    });
  };

  // Efecto para buscar automáticamente el chat cuando se proporciona un número objetivo
  useEffect(() => {
    if (targetPhoneNumber && chats.length > 0 && !loading) {
      const normalizedTarget = normalizePhoneNumber(targetPhoneNumber);
      
      console.log('🔍 Buscando chat para número:', targetPhoneNumber);
      console.log('📱 Número normalizado:', normalizedTarget);
      
      if (normalizedTarget) {
        // Primero buscar en los chats ya cargados
        const foundChat = findChatByPhone(chats, normalizedTarget);
        
        if (foundChat && onSelectChat) {
          console.log('🎯 Chat seleccionado (local):', foundChat.id);
          onSelectChat(foundChat);
        } else if (!targetPhoneSearched && !isSearchingTarget) {
          // No se encontró localmente → buscar via API server-side
          console.log('⚠️ Chat no encontrado en los', chats.length, 'chats pre-cargados, buscando en servidor...');
          setIsSearchingTarget(true);
          
          fetch('/api/chats/search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phoneNumbers: [targetPhoneNumber] })
          })
            .then(res => res.json())
            .then(data => {
              if (data.success && data.data && data.data.length > 0) {
                const foundServerChat = data.data[0];
                console.log('✅ Chat encontrado via API server-side:', foundServerChat.id);
                // Guardar el chat encontrado para que aparezca en la lista
                setServerFoundChat(foundServerChat);
                // Seleccionar el chat encontrado
                if (onSelectChat) {
                  onSelectChat(foundServerChat);
                }
              } else {
                console.warn('⚠️ Chat no encontrado ni localmente ni en servidor para:', normalizedTarget);
              }
            })
            .catch(err => {
              console.error('❌ Error buscando chat en servidor:', err);
            })
            .finally(() => {
              setTargetPhoneSearched(true);
              setIsSearchingTarget(false);
            });
        }
      }
    }
  }, [targetPhoneNumber, chats, loading, onSelectChat, targetPhoneSearched, isSearchingTarget]);

  // Resetear el estado de búsqueda cuando cambia el targetPhoneNumber
  useEffect(() => {
    setTargetPhoneSearched(false);
    setServerFoundChat(null);
  }, [targetPhoneNumber]);

  // Función para obtener el lead asociado a un chat
  const getLeadForChat = (chat) => {
    const chatPhone = getChatPhoneNumber(chat);
    if (!chatPhone) return null;
    
    const normalizedChatPhone = normalizePhoneNumber(chatPhone);
    return leadsMap[normalizedChatPhone] || null;
  };
  
  // Función para detectar si el query es un número de teléfono
  const isPhoneNumber = (query) => {
    const cleaned = query.replace(/[\s\-\(\)\+]/g, '');
    return /^\d+$/.test(cleaned) && cleaned.length >= 6;
  };

  // Estado para almacenar chats encontrados por búsqueda
  const [searchedChats, setSearchedChats] = useState([]);
  const [isSearchingChats, setIsSearchingChats] = useState(false);

  // Cargar SOLO los leads de los chats visibles (incremental) en vez de toda la tabla.
  // Cada teléfono se consulta una sola vez; las nuevas tandas de chats piden solo lo que falta.
  const lookedUpPhonesRef = useRef(new Set());
  useEffect(() => {
    const visibleChats = [...chats, ...searchedChats, ...(serverFoundChat ? [serverFoundChat] : [])];
    const pendingPhones = [];

    visibleChats.forEach(chat => {
      const phone = normalizePhoneNumber(getChatPhoneNumber(chat) || '');
      if (phone && !lookedUpPhonesRef.current.has(phone)) {
        lookedUpPhonesRef.current.add(phone);
        pendingPhones.push(phone);
      }
    });

    if (pendingPhones.length === 0) return;

    setIsLoadingLeads(true);
    getLeadsByPhones(pendingPhones)
      .then(leads => {
        setLeadsMap(prev => {
          const next = { ...prev };
          leads.forEach(lead => {
            const phone = normalizePhoneNumber(lead.telefono || lead.whatsapp_id || '');
            // Si hay más de un lead para el teléfono, mantener el primero (más reciente)
            if (phone && !next[phone]) {
              next[phone] = lead;
            }
          });
          return next;
        });
      })
      .catch(error => {
        console.error('Error loading leads:', error);
        // Permitir reintentar estos teléfonos en la próxima carga
        pendingPhones.forEach(phone => lookedUpPhonesRef.current.delete(phone));
      })
      .finally(() => setIsLoadingLeads(false));
  }, [chats, searchedChats, serverFoundChat]);

  // Scroll infinito: cuando el botón "Cargar más" entra en pantalla, pedir la siguiente tanda.
  // loadMoreChats ya ignora la llamada si hay una carga en curso o no hay más.
  const loadMoreSentinelRef = useRef(null);
  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || searchQuery || !pagination?.has_more) return;

    const observer = new IntersectionObserver(
      entries => {
        if (entries[0]?.isIntersecting) loadMoreChats();
      },
      { rootMargin: '200px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMoreChats, searchQuery, pagination?.has_more]);

  // Cache de la carga exhaustiva: la búsqueda por teléfono y la búsqueda general
  // la comparten, y búsquedas seguidas dentro de 60s no vuelven a pegarle a Chatwoot.
  const allChatsCacheRef = useRef({ at: 0, promise: null });

  // Carga hasta `maxBatches` tandas (cada tanda = 4 páginas de Chatwoot pedidas en paralelo, ~100 chats)
  const loadAllChats = (maxBatches = 5) => {
    const cache = allChatsCacheRef.current;
    if (cache.promise && Date.now() - cache.at < 60_000) {
      return cache.promise;
    }

    const promise = (async () => {
      const allLoadedChats = [];
      const seenIds = new Set();

      for (let batch = 1; batch <= maxBatches; batch++) {
        const response = await fetch(`/api/chats?page=${batch}&assignee_id=all&status=all`);
        if (!response.ok) {
          console.warn(`⚠️ Error en tanda ${batch}:`, response.status);
          break;
        }

        const data = await response.json();
        if (!data.success) break;

        (data.data || []).forEach(chat => {
          if (!seenIds.has(chat.id)) {
            seenIds.add(chat.id);
            allLoadedChats.push(chat);
          }
        });

        if (!data.pagination?.has_more) break;
      }

      return allLoadedChats;
    })().catch(error => {
      console.error('❌ Error loading all chats:', error);
      allChatsCacheRef.current = { at: 0, promise: null };
      return [];
    });

    allChatsCacheRef.current = { at: Date.now(), promise };
    return promise;
  };

  // Función para buscar chats por cualquier término (nombre, teléfono, propiedad, mensaje, etc.)
  const searchAllChatsByQuery = async (query) => {
    if (!query || !query.trim()) {
      return [];
    }

    const searchQuery = query.toLowerCase().trim();
    console.log('🔍 Buscando chats por query:', searchQuery);

    try {
      // Cargar todos los chats disponibles
      const allLoadedChats = await loadAllChats(); // Cargar hasta 20 páginas (1000 chats)
      
      // Filtrar chats que coincidan con el query
      const foundChats = allLoadedChats.filter(chat => {
        // Buscar en nombre del contacto
        const name = getContactName(chat);
        if (name && name.toLowerCase().includes(searchQuery)) {
          return true;
        }
        
        // Buscar en número de teléfono
        const phone = getContactPhone(chat);
        if (phone && phone.toLowerCase().includes(searchQuery)) {
          return true;
        }
        
        // Buscar en número de teléfono normalizado (para búsquedas por número)
        const chatPhone = getChatPhoneNumber(chat);
        if (chatPhone) {
          const normalizedChatPhone = normalizePhoneNumber(chatPhone);
          const normalizedQuery = normalizePhoneNumber(searchQuery);
          if (normalizedChatPhone && normalizedQuery) {
            // Comparación exacta
            if (normalizedChatPhone === normalizedQuery) {
              return true;
            }
            // Comparación por inclusión
            if (normalizedChatPhone.includes(normalizedQuery) || normalizedQuery.includes(normalizedChatPhone)) {
              return true;
            }
            // Comparación por últimos dígitos (útil para números con/sin código de país)
            const minLength = Math.min(normalizedChatPhone.length, normalizedQuery.length);
            if (minLength >= 8) {
              const lastDigits1 = normalizedChatPhone.slice(-Math.min(10, normalizedChatPhone.length));
              const lastDigits2 = normalizedQuery.slice(-Math.min(10, normalizedQuery.length));
              if (lastDigits1 === lastDigits2) {
                return true;
              }
            }
          }
        }
        
        // Buscar en propiedad_interes del lead asociado
        const lead = getLeadForChat(chat);
        if (lead?.propiedad_interes && lead.propiedad_interes.toLowerCase().includes(searchQuery)) {
          return true;
        }
        
        // Buscar en contenido del último mensaje
        const lastMessage = chat.last_non_activity_message?.content;
        if (lastMessage && lastMessage.toLowerCase().includes(searchQuery)) {
          return true;
        }
        
        return false;
      });

      console.log(`🎯 Total de chats encontrados: ${foundChats.length}`);
      return foundChats;
    } catch (error) {
      console.error('❌ Error searching all chats by query:', error);
      return [];
    }
  };

  // Función para cargar más chats y luego buscar por números de teléfono
  const searchChatsByPhoneNumbers = async (phoneNumbers) => {
    if (!phoneNumbers || phoneNumbers.length === 0) {
      return [];
    }

    console.log('🔍 Buscando chats para números:', phoneNumbers);
    const normalizedPhones = phoneNumbers.map(p => normalizePhoneNumber(p)).filter(Boolean);
    console.log('  Números normalizados:', normalizedPhones);

    const phonesToFind = new Set(normalizedPhones);
    const foundChats = [];

    try {
      // Cargar todos los chats disponibles
      const allLoadedChats = await loadAllChats();

      // Ahora buscar entre todos los chats cargados
      allLoadedChats.forEach(chat => {
        const chatPhone = getChatPhoneNumber(chat);
        if (chatPhone) {
          const normalizedChatPhone = normalizePhoneNumber(chatPhone);
          
          // Verificar coincidencia exacta
          if (phonesToFind.has(normalizedChatPhone)) {
            if (!foundChats.find(c => c.id === chat.id)) {
              console.log(`✅ Chat encontrado (exacto): ${chat.id} para número ${normalizedChatPhone}`);
              foundChats.push(chat);
              phonesToFind.delete(normalizedChatPhone);
            }
          } else {
            // Verificar coincidencia parcial
            const phonesArray = Array.from(phonesToFind);
            for (const searchPhone of phonesArray) {
              // Comparación por últimos dígitos
              const minLength = Math.min(normalizedChatPhone.length, searchPhone.length);
              if (minLength >= 8) {
                const lastDigits1 = normalizedChatPhone.slice(-Math.min(10, normalizedChatPhone.length));
                const lastDigits2 = searchPhone.slice(-Math.min(10, searchPhone.length));
                if (lastDigits1 === lastDigits2) {
                  if (!foundChats.find(c => c.id === chat.id)) {
                    console.log(`✅ Chat encontrado (últimos dígitos): ${chat.id} - Chat: ${normalizedChatPhone} vs Buscado: ${searchPhone}`);
                    foundChats.push(chat);
                    phonesToFind.delete(searchPhone);
                    break;
                  }
                }
              }
              
              // Comparación por inclusión
              if (normalizedChatPhone.includes(searchPhone) || searchPhone.includes(normalizedChatPhone)) {
                if (!foundChats.find(c => c.id === chat.id)) {
                  console.log(`✅ Chat encontrado (inclusión): ${chat.id} - Chat: ${normalizedChatPhone} vs Buscado: ${searchPhone}`);
                  foundChats.push(chat);
                  phonesToFind.delete(searchPhone);
                  break;
                }
              }
            }
          }
        }
      });

      console.log(`🎯 Total de chats encontrados: ${foundChats.length}`);
      if (phonesToFind.size > 0) {
        console.log(`⚠️ Números no encontrados:`, Array.from(phonesToFind));
      }

      return foundChats;
    } catch (error) {
      console.error('❌ Error searching chats by phone numbers:', error);
      return [];
    }
  };

  // Busca directo por contacto en Chatwoot: cubre chats viejos y resueltos, que
  // loadAllChats no trae (solo recorre las últimas ~500 conversaciones abiertas).
  const searchChatsOnServer = async ({ phoneNumbers = [], query = '' }) => {
    try {
      const response = await fetch('/api/chats/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumbers, query })
      });
      if (!response.ok) {
        console.warn('⚠️ Error buscando chats en servidor:', response.status);
        return [];
      }
      const data = await response.json();
      return data.success ? data.data || [] : [];
    } catch (error) {
      console.error('❌ Error buscando chats en servidor:', error);
      return [];
    }
  };

  // Efecto para buscar leads y chats cuando cambia el query de búsqueda
  useEffect(() => {
    // Evita que una búsqueda anterior más lenta pise los resultados de la actual
    let cancelled = false;

    const performSearch = async () => {
      if (!searchQuery.trim()) {
        setSearchedLeads([]);
        setSearchedChats([]);
        setIsSearchingLeads(false);
        setIsSearchingChats(false);
        return;
      }
      
      const query = searchQuery.trim();
      const queryIsPhone = isPhoneNumber(query);
      
      // Buscar leads
      setIsSearchingLeads(true);
      let leadsResults = [];
      try {
        leadsResults = await searchLeads(query);
        if (cancelled) return;
        setSearchedLeads(leadsResults);
      } catch (error) {
        if (cancelled) return;
        console.error('Error searching leads:', error);
        setSearchedLeads([]);
      } finally {
        if (!cancelled) setIsSearchingLeads(false);
      }
      
      // SIEMPRE buscar chats cuando hay un query de búsqueda
      // Esto asegura que busquemos en TODA la lista de chats, no solo en los 25 iniciales
      setIsSearchingChats(true);
      try {
        let foundChats = [];

        // Los teléfonos de los leads resuelven los números parciales y los nombres que
        // difieren entre el CRM y Chatwoot. El endpoint compara los últimos 10 dígitos,
        // así que necesita números completos.
        const queryDigits = queryIsPhone ? query.replace(/\D/g, '') : '';
        const isFullPhone = queryDigits.length >= 10;
        const leadPhones = leadsResults
          .map(lead => normalizePhoneNumber(lead.telefono || lead.whatsapp_id || ''))
          .filter(phone => phone.length >= 10);
        const phonesByLast10 = new Map(
          [...(isFullPhone ? [queryDigits] : []), ...leadPhones].map(phone => [phone.slice(-10), phone])
        );
        const phonesToSearch = [...phonesByLast10.values()].slice(0, 10);
        // Con 1 o 2 letras coincide casi cualquier contacto
        const textToSearch = !queryIsPhone && query.length >= 3 ? query : '';

        if (phonesToSearch.length > 0 || textToSearch) {
          foundChats = await searchChatsOnServer({ phoneNumbers: phonesToSearch, query: textToSearch });
          if (cancelled) return;

          if (foundChats.length > 0) {
            // Mostrar ya lo encontrado mientras sigue la carga exhaustiva
            setSearchedChats(foundChats);
            // Con el número completo ya está resuelto: no hace falta seguir
            if (isFullPhone) return;
          }
        }

        // Si es un número de teléfono o encontramos leads, usar búsqueda por números (más eficiente)
        if (queryIsPhone || leadsResults.length > 0) {
          const phoneNumbers = [];
          
          // Si es un número, agregarlo directamente
          if (queryIsPhone) {
            phoneNumbers.push(query);
          }
          
          // Agregar números de los leads encontrados
          leadsResults.forEach(lead => {
            const phone = lead.telefono || lead.whatsapp_id || '';
            if (phone) {
              phoneNumbers.push(phone);
            }
          });
          
          // Buscar chats por estos números
          if (phoneNumbers.length > 0) {
            const loadedMatches = await searchChatsByPhoneNumbers(phoneNumbers);
            const foundIds = new Set(foundChats.map(chat => chat.id));
            foundChats = [...foundChats, ...loadedMatches.filter(chat => !foundIds.has(chat.id))];
          }
        }
        
        // SIEMPRE hacer una búsqueda general por query para encontrar por nombre, mensaje, propiedad, etc.
        // Esto asegura que encontremos chats incluso si no están en los leads o no es un número
        const generalSearchChats = await searchAllChatsByQuery(query);
        if (cancelled) return;
        
        // Combinar resultados, eliminando duplicados
        const allFoundChats = [...foundChats];
        generalSearchChats.forEach(chat => {
          if (!allFoundChats.find(c => c.id === chat.id)) {
            allFoundChats.push(chat);
          }
        });
        
        setSearchedChats(allFoundChats);
      } catch (error) {
        if (cancelled) return;
        console.error('Error searching chats:', error);
        setSearchedChats([]);
      } finally {
        if (!cancelled) setIsSearchingChats(false);
      }
    };
    
    // Debounce la búsqueda para evitar demasiadas llamadas
    const timeoutId = setTimeout(performSearch, 300);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [searchQuery]);

  // Función para filtrar chats basado en la búsqueda
  const filterChats = (chatsList) => {
    if (!searchQuery.trim()) {
      return chatsList;
    }
    
    const query = searchQuery.toLowerCase().trim();
    
    // Primero filtrar por chats cargados (búsqueda local)
    const localMatches = chatsList.filter(chat => {
      // Buscar en nombre del contacto
      const name = getContactName(chat);
      if (name && name.toLowerCase().includes(query)) {
        return true;
      }
      
      // Buscar en número de teléfono
      const phone = getContactPhone(chat);
      if (phone && phone.toLowerCase().includes(query)) {
        return true;
      }
      
      // Buscar en propiedad_interes del lead asociado
      const lead = getLeadForChat(chat);
      if (lead?.propiedad_interes && lead.propiedad_interes.toLowerCase().includes(query)) {
        return true;
      }
      
      // Buscar en contenido del último mensaje
      const lastMessage = chat.last_non_activity_message?.content;
      if (lastMessage && lastMessage.toLowerCase().includes(query)) {
        return true;
      }
      
      return false;
    });
    
    return localMatches;
  };


  // Función para obtener chats que coinciden con leads buscados
  const getMatchingChatsForSearchedLeads = () => {
    // Primero buscar en chats ya cargados
    const localMatches = [];
    if (searchedLeads.length > 0) {
      searchedLeads.forEach(lead => {
        const leadPhone = normalizePhoneNumber(lead.telefono || lead.whatsapp_id || '');
        if (leadPhone) {
          const matchingChat = chats.find(chat => {
            const chatPhone = getChatPhoneNumber(chat);
            if (!chatPhone) return false;
            const normalizedChatPhone = normalizePhoneNumber(chatPhone);
            return normalizedChatPhone === leadPhone;
          });
          
          if (matchingChat && !localMatches.find(c => c.id === matchingChat.id)) {
            localMatches.push(matchingChat);
          }
        }
      });
    }
    
    // Combinar con chats encontrados en la búsqueda
    const allMatches = [...localMatches];
    searchedChats.forEach(chat => {
      if (!allMatches.find(c => c.id === chat.id)) {
        allMatches.push(chat);
      }
    });
    
    return allMatches;
  };
  
  // Select de campaña: solo campañas activas. Si el lead tiene una que ya no está activa,
  // se muestra igual para no borrarla sin querer.
  const CampanaSelect = ({ value, onChange, onCancel, disabled }) => {
    const opciones = value && !campanasActivas.some(c => c.toLowerCase() === value.trim().toLowerCase())
      ? [value, ...campanasActivas]
      : campanasActivas;
    return (
      <select
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}
        className="px-1 py-0.5 text-[10px] border border-purple-300 rounded focus:outline-none focus:ring-1 focus:ring-purple-500 max-w-[160px] bg-white"
        autoFocus
        disabled={disabled}
      >
        <option value="">Sin campaña</option>
        {opciones.map(nombre => (
          <option key={nombre} value={nombre}>{nombre}</option>
        ))}
      </select>
    );
  };

  // Componente de menú desplegable con acciones del chat
  const ChatActionsMenu = ({ chat, lead, isRead, markAsRead, markAsUnread, removeManualOverride, leadsMap, setLeadsMap }) => {
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [isEditingPropiedad, setIsEditingPropiedad] = useState(false);
    const [editValue, setEditValue] = useState(lead?.propiedad_interes || '');
    const [isSaving, setIsSaving] = useState(false);
    
    // Verificar si hay un override manual
    const hasManualOverride = readChats[chat.id]?.manualOverride !== undefined;
    
    // Cerrar menú al hacer clic fuera
    useEffect(() => {
      const handleClickOutside = (event) => {
        if (isMenuOpen && !event.target.closest('.chat-actions-menu')) {
          setIsMenuOpen(false);
        }
      };
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isMenuOpen]);
    
    const handleSavePropiedad = async (valor) => {
      if (!lead) return;
      setEditValue(valor);
      setIsSaving(true);
      try {
        const updatedLead = await updateLead(lead.id, { propiedad_interes: valor || null });
        if (!updatedLead) throw new Error('updateLead devolvió null');
        if (updatedLead) {
          const phone = lead.telefono || lead.whatsapp_id || '';
          if (phone) {
            const normalizedPhone = normalizePhoneNumber(phone);
            if (normalizedPhone) {
              setLeadsMap(prev => ({
                ...prev,
                [normalizedPhone]: updatedLead
              }));
            }
          }
          setIsEditingPropiedad(false);
          setIsMenuOpen(false);
        }
      } catch (error) {
        console.error('Error updating propiedad_interes:', error);
        alert('Error al actualizar la campaña del lead');
      } finally {
        setIsSaving(false);
      }
    };
    
    const handleToggleRead = () => {
      if (isRead) {
        markAsUnread();
      } else {
        markAsRead();
      }
      setIsMenuOpen(false);
    };
    
    if (isEditingPropiedad) {
      return (
        <div className="flex items-center gap-1 chat-actions-menu">
          <CampanaSelect
            value={editValue}
            onChange={handleSavePropiedad}
            onCancel={() => {
              setEditValue(lead?.propiedad_interes || '');
              setIsEditingPropiedad(false);
            }}
            disabled={isSaving}
          />
          <button
            onClick={() => {
              setEditValue(lead?.propiedad_interes || '');
              setIsEditingPropiedad(false);
            }}
            disabled={isSaving}
            className="p-0.5 text-red-600 hover:text-red-700 disabled:opacity-50"
            title="Cancelar"
          >
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      );
    }
    
    return (
      <div className="relative chat-actions-menu">
        <button
          onClick={(e) => {
            e.stopPropagation();
            setIsMenuOpen(!isMenuOpen);
          }}
          className="p-1 text-gray-400 hover:text-gray-600 rounded hover:bg-gray-100 transition-colors"
          title="Opciones del chat"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />
          </svg>
        </button>
        
        {isMenuOpen && (
          <div className="absolute right-0 top-full mt-1 w-48 bg-white rounded-md shadow-lg border border-gray-200 z-30 py-1">
            {hasManualOverride && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  removeManualOverride(chat.id);
                  setIsMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-2"
                title="Remover marcado manual y volver a la lógica automática"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                Usar lógica automática
              </button>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleToggleRead();
              }}
              className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-2"
              title={hasManualOverride ? "Cambiar marcado manual" : "Marcar manualmente (override)"}
            >
              {isRead ? (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                  </svg>
                  Marcar como no leído {hasManualOverride && '(manual)'}
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  Marcar como leído {hasManualOverride && '(manual)'}
                </>
              )}
            </button>
            
            {lead && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setIsEditingPropiedad(true);
                  setIsMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                </svg>
                {lead.propiedad_interes ? 'Cambiar campaña' : 'Asignar campaña'}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };
  
  // Componente para etiqueta editable de propiedad_interes (mantenido para compatibilidad pero ahora se usa en el menú)
  const EditablePropiedadInteres = ({ lead, chat, leadsMap, setLeadsMap }) => {
    const [isEditing, setIsEditing] = useState(false);
    const [editValue, setEditValue] = useState(lead?.propiedad_interes || '');
    const [isSaving, setIsSaving] = useState(false);
    
    const handleSave = async (valor) => {
      if (!lead) return;
      setEditValue(valor);
      setIsSaving(true);
      try {
        const updatedLead = await updateLead(lead.id, { propiedad_interes: valor || null });
        if (!updatedLead) throw new Error('updateLead devolvió null');
        if (updatedLead) {
          // Actualizar el mapa de leads
          const phone = lead.telefono || lead.whatsapp_id || '';
          if (phone) {
            const normalizedPhone = normalizePhoneNumber(phone);
            if (normalizedPhone) {
              setLeadsMap(prev => ({
                ...prev,
                [normalizedPhone]: updatedLead
              }));
            }
          }
          setIsEditing(false);
        }
      } catch (error) {
        console.error('Error updating propiedad_interes:', error);
        alert('Error al actualizar la campaña del lead');
      } finally {
        setIsSaving(false);
      }
    };
    
    const handleCancel = () => {
      setEditValue(lead?.propiedad_interes || '');
      setIsEditing(false);
    };
    
    if (!lead) return null;
    
    if (isEditing) {
      return (
        <div className="flex items-center gap-1">
          <CampanaSelect
            value={editValue}
            onChange={handleSave}
            onCancel={handleCancel}
            disabled={isSaving}
          />
          <button
            onClick={handleCancel}
            disabled={isSaving}
            className="p-0.5 text-red-600 hover:text-red-700 disabled:opacity-50"
            title="Cancelar"
          >
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      );
    }
    
    return (
      <div className="flex items-center gap-1">
        {lead.propiedad_interes ? (
          <span 
            className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-100 text-purple-800 border border-purple-200 cursor-pointer hover:bg-purple-200 transition-colors max-w-[160px] truncate"
            onClick={() => setIsEditing(true)}
            title={lead.propiedad_interes}
          >
            <svg className="w-2.5 h-2.5 mr-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
            </svg>
            <span className="truncate">{lead.propiedad_interes}</span>
          </span>
        ) : (
          <button
            onClick={() => setIsEditing(true)}
            className="p-0.5 text-gray-400 hover:text-purple-600 rounded hover:bg-purple-50 transition-colors"
            title="Asignar campaña"
          >
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
          </button>
        )}
      </div>
    );
  };
  
  // Componente para mostrar seguimientos_count
  const SeguimientosCount = ({ lead }) => {
    if (!lead) return null;
    
    const count = lead.seguimientos_count || 0;
    
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-100 text-blue-800 border border-blue-200">
        <svg className="w-2.5 h-2.5 mr-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        {count}
      </span>
    );
  };

  // Hora del último mensaje estilo WhatsApp: hoy → "14:32", ayer → "Ayer", última semana → "lun", resto → "12/10/26"
  const formatChatTime = (timestampMs) => {
    if (!timestampMs) return '';
    const date = new Date(timestampMs);
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    if (timestampMs >= startOfToday) {
      return new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit' }).format(date);
    }
    if (timestampMs >= startOfToday - dayMs) {
      return 'Ayer';
    }
    if (timestampMs >= startOfToday - 6 * dayMs) {
      return new Intl.DateTimeFormat('es-AR', { weekday: 'short' }).format(date).replace('.', '');
    }
    return new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' }).format(date);
  };

  // Texto de vista previa del último mensaje (con fallback para adjuntos)
  const getLastMessagePreview = (chat) => {
    const message = chat.last_non_activity_message;
    if (!message) return 'Sin mensajes';
    if (message.content && message.content.trim()) return message.content;
    if (Array.isArray(message.attachments) && message.attachments.length > 0) {
      const type = message.attachments[0]?.file_type;
      if (type === 'image') return '📷 Foto';
      if (type === 'audio') return '🎤 Audio';
      if (type === 'video') return '🎥 Video';
      return '📎 Archivo';
    }
    return 'Sin mensajes';
  };

  const stopPropagation = (e) => e.stopPropagation();
  
  // Obtener chats que coinciden con leads buscados
  const matchingChatsFromSearch = getMatchingChatsForSearchedLeads();
  
  // Cuando hay una búsqueda activa, usar los chats encontrados en la búsqueda exhaustiva
  // De lo contrario, usar los chats locales filtrados
  // Incluir el chat encontrado via server-side si existe y no está ya en la lista
  const chatsWithServerFound = serverFoundChat && !chats.find(c => c.id === serverFoundChat.id)
    ? [serverFoundChat, ...chats]
    : chats;
  const localFilteredChats = filterChats(chatsWithServerFound);
  const allFilteredChats = searchQuery.trim()
    ? (searchedChats.length > 0 
        ? searchedChats // Usar resultados de búsqueda exhaustiva
        : [...new Map([...localFilteredChats, ...matchingChatsFromSearch].map(chat => [chat.id, chat])).values()] // Fallback a búsqueda local + leads
      )
    : localFilteredChats; // Sin búsqueda, mostrar todos los chats locales

  if (loading) {
    return <ChatListSkeleton />;
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-4">
        <div className="flex items-start">
          <svg className="h-5 w-5 text-red-400 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div className="ml-3">
            <h3 className="text-sm font-medium text-red-800">Error al cargar los chats</h3>
            <p className="text-sm text-red-700 mt-1">{error}</p>
            <button 
              onClick={refreshChats}
              className="mt-2 text-sm text-red-600 hover:text-red-800 font-medium"
            >
              Intentar de nuevo
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (chats.length === 0 && !loading) {
    return (
      <div className="text-center py-12">
        <svg className="w-16 h-16 text-gray-300 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
        </svg>
        <p className="text-gray-500 text-lg font-medium">No hay conversaciones</p>
        <p className="text-gray-400 text-sm mt-1">No hay conversaciones de WhatsApp disponibles</p>
        <button 
          onClick={refreshChats}
          className="mt-4 text-sm px-2 py-2 bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors"
        >
          Actualizar
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-full">
      {/* Header con búsqueda y botón de refresh - fijo */}
      <div className="flex-shrink-0 p-3 border-b border-gray-200 bg-white">
        <div className="flex justify-between items-center mb-2">
          <div>
            <h2 className="text-sm font-semibold text-gray-800">
              Chats de WhatsApp ({searchQuery ? allFilteredChats.length : chats.length})
              {(isSearchingLeads || isSearchingChats) && searchQuery.trim() && (
                <span className="text-xs text-gray-500 ml-2">Buscando...</span>
              )}
            </h2>
          </div>
          <button 
            onClick={refreshChats}
            disabled={loading}
            className="px-3 py-2 text-sm bg-white rounded-md hover:bg-gray-50 transition-colors disabled:opacity-50"
          >
            <svg className="h-4 w-4 inline mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>
        
        {/* Barra de búsqueda */}
        <div className="relative">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nombre, teléfono, propiedad..."
            className="w-full px-3 py-2 pl-9 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          />
          <svg 
            className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" 
            fill="none" 
            stroke="currentColor" 
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600"
              title="Limpiar búsqueda"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Indicador de búsqueda de chat por targetPhoneNumber */}
      {isSearchingTarget && (
        <div className="flex-shrink-0 px-4 py-2 bg-blue-50 border-b border-blue-200">
          <div className="flex items-center gap-2">
            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
            <span className="text-xs text-blue-700">Buscando conversación...</span>
          </div>
        </div>
      )}

      {/* Lista de chats - scrolleable */}
      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {allFilteredChats.length === 0 && searchQuery ? (
          <div className="text-center py-8">
            {(isSearchingLeads || isSearchingChats) ? (
              <>
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600 mx-auto mb-3"></div>
                <p className="text-gray-500 text-sm">Buscando en la base de datos...</p>
                {isSearchingChats && (
                  <p className="text-gray-400 text-xs mt-1">Buscando chats en Chatwoot...</p>
                )}
              </>
            ) : (
              <>
                <svg className="w-12 h-12 text-gray-300 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <p className="text-gray-500 text-sm">No se encontraron chats</p>
                <p className="text-gray-400 text-xs mt-1">Intenta con otros términos de búsqueda</p>
                {searchedLeads.length > 0 && (
                  <p className="text-gray-400 text-xs mt-1">
                    Se encontraron {searchedLeads.length} lead(s) pero no tienen chat asociado
                  </p>
                )}
              </>
            )}
          </div>
        ) : (
          allFilteredChats.map((chat) => {
          const isRead = isChatRead(chat);
          const isSelected = selectedChat?.id === chat.id;
          
          const lead = getLeadForChat(chat);
          const name = getContactName(chat);
          const displayName = name || getContactPhone(chat) || getContactInfo(chat);
          const lastMessageTime = formatChatTime(getLastMessageTimestamp(chat));
          const lastMessageFromAgent = isLastMessageFromAgent(chat);
          const hasTags = Boolean(lead);

          return (
          <div
            key={chat.id}
            onClick={() => handleChatSelect(chat)}
            onContextMenu={(e) => {
              e.preventDefault();
              // Toggle read/unread con clic derecho
              if (isRead) {
                markAsUnread(chat.id);
              } else {
                markAsRead(chat.id);
              }
            }}
            className={`group relative flex gap-3 rounded-lg px-3 py-2.5 cursor-pointer transition-colors border ${
              isSelected
                ? 'bg-green-50 border-green-200'
                : !isRead
                  ? 'bg-blue-50/40 border-transparent hover:bg-blue-50'
                  : 'bg-white border-transparent hover:bg-gray-50'
            }`}
          >
            <ChatAvatar
              url={chat.avatar_url || chat.meta?.sender?.thumbnail}
              name={name}
              isRead={isRead}
            />

            <div className="flex-1 min-w-0">
              {/* Fila 1: nombre + hora del último mensaje */}
              <div className="flex items-baseline justify-between gap-2">
                <h3 className={`text-sm truncate ${!isRead ? 'font-semibold text-gray-900' : 'font-medium text-gray-800'}`}>
                  {displayName}
                </h3>
                {lastMessageTime && (
                  <span className={`text-[11px] flex-shrink-0 tabular-nums ${!isRead ? 'text-blue-600 font-semibold' : 'text-gray-400'}`}>
                    {lastMessageTime}
                  </span>
                )}
              </div>

              {/* Fila 2: vista previa del último mensaje + indicador de no leído */}
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <p className={`text-xs truncate ${!isRead ? 'text-gray-700' : 'text-gray-500'}`}>
                  {lastMessageFromAgent && (
                    <span className="text-gray-400">Vos: </span>
                  )}
                  {getLastMessagePreview(chat)}
                </p>
                <div className="flex items-center gap-1 flex-shrink-0">
                  {!isRead && (
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-500" aria-label="No leído"></span>
                  )}
                  {/* Sin lead no hay fila de etiquetas: el menú va acá */}
                  {!hasTags && (
                    <div className="opacity-60 group-hover:opacity-100 transition-opacity" onClick={stopPropagation}>
                      <ChatActionsMenu
                        chat={chat}
                        lead={lead}
                        isRead={isRead}
                        markAsRead={() => markAsRead(chat.id, getLastMessageTimestamp(chat))}
                        markAsUnread={() => markAsUnread(chat.id)}
                        removeManualOverride={removeManualOverride}
                        leadsMap={leadsMap}
                        setLeadsMap={setLeadsMap}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Fila 3: etiquetas del lead (propiedad, toque, seguimientos) + acciones */}
              {hasTags && (
                <div className="mt-1.5 flex items-center gap-1.5 min-w-0">
                  <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden" onClick={stopPropagation}>
                    <EditablePropiedadInteres lead={lead} setLeadsMap={setLeadsMap} />
                    {lead.toque_register && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 flex-shrink-0">
                        {lead.toque_register}
                      </span>
                    )}
                    <SeguimientosCount lead={lead} />
                  </div>
                  <div className="flex-shrink-0 opacity-60 group-hover:opacity-100 transition-opacity" onClick={stopPropagation}>
                    <ChatActionsMenu
                      chat={chat}
                      lead={lead}
                      isRead={isRead}
                      markAsRead={() => markAsRead(chat.id, getLastMessageTimestamp(chat))}
                      markAsUnread={() => markAsUnread(chat.id)}
                      removeManualOverride={removeManualOverride}
                      leadsMap={leadsMap}
                      setLeadsMap={setLeadsMap}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
          );
        })
        )}
        
        {/* Botón "Cargar más" - Solo mostrar si no hay búsqueda activa */}
        {!searchQuery && pagination && pagination.has_more && (
          <div ref={loadMoreSentinelRef} className="flex justify-center py-4">
            <button
              onClick={loadMoreChats}
              disabled={loadingMore}
              className="px-4 py-2 bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {loadingMore ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                  <span>Cargando...</span>
                </>
              ) : (
                <>
                  <span>Cargar más</span>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </>
              )}
            </button>
          </div>
        )}
        
        {/* Debug info - remover en producción */}
        {process.env.NODE_ENV === 'development' && pagination && (
          <div className="text-xs text-gray-400 px-4 pb-2">
            Página {pagination.current_page} de {pagination.total_pages || '?'} | 
            {pagination.has_more ? ' Hay más' : ' No hay más'} | 
            Total: {chats.length} chats
          </div>
        )}
      </div>
    </div>
  );
};

export default ChatList;
