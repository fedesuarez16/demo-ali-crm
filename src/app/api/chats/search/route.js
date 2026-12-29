import { NextResponse } from 'next/server';

// Función para normalizar números de teléfono
const normalizePhoneNumber = (phone) => {
  if (!phone) return '';

  // Remover @s.whatsapp.net si existe
  let normalized = phone.replace('@s.whatsapp.net', '');

  // Remover prefijos comunes
  normalized = normalized.replace(/^WAID:/i, '');
  normalized = normalized.replace(/^whatsapp:/i, '');

  // Remover todo lo que no sean números y el símbolo +
  normalized = normalized.replace(/[^\d+]/g, '');

  // Remover + al inicio para comparación consistente
  normalized = normalized.replace(/^\+/, '');

  return normalized;
};

// Convención del proyecto: comparar por los últimos 10 dígitos
const last10 = (digits) => digits.slice(-10);

// Tope de contactos por búsqueda de texto (cada uno implica un pedido más a Chatwoot)
const MAX_CONTACTS_BY_TEXT = 20;

export async function POST(request) {
  try {
    const body = await request.json();
    const phoneNumbers = Array.isArray(body.phoneNumbers) ? body.phoneNumbers : [];
    // Texto libre: Chatwoot lo busca en el nombre del contacto
    const textQuery = typeof body.query === 'string' ? body.query.trim() : '';

    if (phoneNumbers.length === 0 && !textQuery) {
      return NextResponse.json(
        { error: 'Se requiere un array de números de teléfono o un texto a buscar' },
        { status: 400 }
      );
    }

    // Validar variables de entorno
    const chatwootUrl = process.env.CHATWOOT_URL;
    const accountId = process.env.CHATWOOT_ACCOUNT_ID;
    const apiToken = process.env.CHATWOOT_API_TOKEN;

    if (!chatwootUrl || !accountId || !apiToken) {
      return NextResponse.json(
        {
          error: 'Variables de entorno de Chatwoot no configuradas',
        },
        { status: 500 }
      );
    }

    const baseUrl = chatwootUrl.endsWith('/') ? chatwootUrl.slice(0, -1) : chatwootUrl;
    const headers = {
      'Content-Type': 'application/json',
      'api_access_token': apiToken,
    };

    const foundChats = [];
    const seenConversationIds = new Set();
    const notFound = [];

    // contacts/search matchea nombre, phone_number e identifier (cubre formatos JID/WAID)
    const searchContacts = async (query) => {
      const searchRes = await fetch(
        `${baseUrl}/api/v1/accounts/${accountId}/contacts/search?q=${encodeURIComponent(query)}&sort=-last_activity_at`,
        { headers }
      );

      if (!searchRes.ok) {
        console.warn('⚠️ Error buscando contacto:', searchRes.status);
        return [];
      }

      const searchData = await searchRes.json();
      return searchData.payload || [];
    };

    // Agrega a foundChats las conversaciones del contacto. Devuelve si tenía alguna.
    const addConversations = async (contact) => {
      const convRes = await fetch(
        `${baseUrl}/api/v1/accounts/${accountId}/contacts/${contact.id}/conversations`,
        { headers }
      );

      if (!convRes.ok) {
        console.warn(`⚠️ Error obteniendo conversaciones del contacto ${contact.id}:`, convRes.status);
        return false;
      }

      const convData = await convRes.json();
      const conversations = convData.payload || [];

      for (const conversation of conversations) {
        if (seenConversationIds.has(conversation.id)) continue;
        seenConversationIds.add(conversation.id);

        foundChats.push({
          ...conversation,
          enriched_phone_number: normalizePhoneNumber(contact.phone_number || contact.identifier || '') || null,
          enriched_identifier: contact.identifier || null,
          enriched_phone_raw: contact.phone_number || null,
          enriched_phone_candidates: [contact.phone_number, contact.identifier].filter(Boolean),
        });
      }

      return conversations.length > 0;
    };

    const searchByPhone = async (rawPhone) => {
      const normalized = normalizePhoneNumber(rawPhone);
      if (!normalized) return;

      const target = last10(normalized);

      // Se reintenta con los últimos 10 dígitos por si el contacto está guardado
      // sin código de país.
      let matchingContacts = [];
      for (const query of new Set([normalized, target])) {
        matchingContacts = (await searchContacts(query)).filter(contact =>
          [contact.phone_number, contact.identifier]
            .filter(Boolean)
            .map(normalizePhoneNumber)
            .some(candidate => candidate && last10(candidate) === target)
        );

        if (matchingContacts.length > 0) break;
      }

      // Puede haber contactos duplicados para el mismo número
      const results = await Promise.all(matchingContacts.map(addConversations));
      if (!results.some(Boolean)) notFound.push(normalized);
    };

    const searchByText = async (text) => {
      const contacts = await searchContacts(text);
      await Promise.all(contacts.slice(0, MAX_CONTACTS_BY_TEXT).map(addConversations));
    };

    await Promise.all([
      ...phoneNumbers.map(searchByPhone),
      ...(textQuery ? [searchByText(textQuery)] : []),
    ]);

    // Más reciente primero — el cliente selecciona data[0]
    foundChats.sort((a, b) =>
      (b.last_activity_at || b.timestamp || 0) - (a.last_activity_at || a.timestamp || 0)
    );

    console.log(`🎯 Total de chats encontrados: ${foundChats.length}`);
    if (notFound.length > 0) {
      console.log('⚠️ Números sin conversación en Chatwoot:', notFound);
    }

    return NextResponse.json({
      success: true,
      data: foundChats,
      total: foundChats.length,
    });

  } catch (error) {
    console.error('❌ Error en búsqueda de chats:', error);
    return NextResponse.json(
      { error: 'Error al buscar chats', message: error.message },
      { status: 500 }
    );
  }
}
