import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAndSanitizeReflectionJson } from '../api/lib/reflectCore.ts';
import {
  buildStatusCaptionText,
  buildWhatsAppChatText,
  type PublicSharePayload,
} from '../src/services/whatsappShare.ts';
import {
  detectWordTone,
  detectWordToneDetailed,
  normalizeToneId,
} from '../src/utils/wordTone.ts';

test('WT1. Detecta duelo / cansancio implícito SIN palabras literales ("fuerza", "duelo", "cansancio") -> fuerza', () => {
  const grief = detectWordTone({
    reflection:
      'Cuando alguien parte y queda esa silla vacía en la mesa, cuesta seguir caminando con el alma sin batería.',
    whatsappSummary: 'Incluso en días grises que se sienten cuesta arriba, no caminas solo.',
  });
  assert.equal(grief.id, 'fuerza');
  assert.equal(grief.primaryEmoji, '💪');
  assert.equal(grief.closingPrompt, 'Un paso a la vez, no estás solo/a.');

  const exhaustion = detectWordTone({
    reflection:
      'Llevas semanas cargando con todo sin pausa y sientes que ya se acabó la batería; hoy no tienes que rendirte ni poder con todo a la vez.',
  });
  assert.equal(exhaustion.id, 'fuerza');
});

test('WT2. Detecta espera / rumbo / decisiones implícitas SIN "guía" ni "sabiduría" -> guia', () => {
  const decision = detectWordTone({
    reflection:
      'No necesitas ver el mapa entero del año; basta con dar el siguiente paso sin prisa antes de elegir rumbo y cerrar una etapa.',
    whatsappSummary: 'Antes de decidir, busca luz para el paso de hoy.',
  });
  assert.equal(decision.id, 'guia');
  assert.equal(decision.primaryEmoji, '🧭');
  assert.equal(decision.closingPrompt, 'Que tengas claridad en tu camino.');
});

test('WT3. Detecta vínculo / reconciliación / perdón implícito SIN "amor" ni "perdón" -> amor', () => {
  const reconciliation = detectWordTone({
    reflection:
      'Tender un puente en casa, dejar el orgullo a un lado y cerrar viejas heridas abre una segunda oportunidad para volver a hablar sin reproches.',
    whatsappSummary: 'Escuchar antes de responder construye cercanía real con los tuyos.',
  });
  assert.equal(reconciliation.id, 'amor');
  assert.equal(reconciliation.primaryEmoji, '❤️');
  assert.equal(reconciliation.closingPrompt, 'Que esto abrace tu corazón hoy.');
});

test('WT4. Detecta alivio / tregua / calma implícita SIN "paz" ni "calma" -> paz', () => {
  const relief = detectWordTone({
    reflection:
      'Cuando la cabeza no para de dar vueltas de madrugada, hacer una pausa, bajar el ritmo y soltar el control te regala una tregua real.',
    whatsappSummary: 'Baja la guardia hoy y date un respiro en silencio.',
  });
  assert.equal(relief.id, 'paz');
  assert.equal(relief.primaryEmoji, '🕊️');
  assert.equal(relief.closingPrompt, 'Respira hondo hoy.');
});

test('WT5. Detecta plenitud / favor implícito SIN "gratitud" ni "gracias" -> gratitud', () => {
  const fullness = detectWordTone({
    reflection:
      'Mirar lo que sí tienes hoy y disfrutar los detalles sencillos le devuelve sabor a los días y llena la jornada de plenitud y favor.',
    whatsappSummary: 'Hay motivos reales para celebrar lo bueno que ocurrió hoy.',
  });
  assert.equal(fullness.id, 'gratitud');
  assert.equal(fullness.primaryEmoji, '🙏');
  assert.equal(fullness.closingPrompt, 'Hoy toca agradecer lo bueno.');
});

test('WT6. Mantiene "general" solo cuando el texto es genuinamente neutro o ambiguo sin señal suficiente', () => {
  const neutral = detectWordTone({
    reference: 'Génesis 1:1',
    verseText: 'En el principio creó Dios los cielos y la tierra.',
  });
  assert.equal(neutral.id, 'general');
  assert.equal(neutral.closingPrompt, '¿Cómo te llega esto hoy?');

  // Empate débil entre dos señales leves -> general
  const ambiguous = detectWordToneDetailed({
    verseText: 'El abrigo y el valor.',
  });
  assert.equal(ambiguous.profile.id, 'general');
});

test('WT7. Campo opcional "tone" en /api/reflect: acepta 6 perfiles (incluyendo tilde "guía"), ignora inválidos y actúa como señal secundaria', () => {
  const validJson = parseAndSanitizeReflectionJson(
    JSON.stringify({
      intent: 'estudio',
      tone: 'guía',
      greeting: 'Buena pregunta.',
      references: [{ bookId: 'PRO', chapter: 3, verseStart: 5, verseEnd: 5 }],
      reflection: 'Este pasaje habla de tomar pasos con serenidad.',
      practicalStep: '',
      outline: { title: '', hook: '', points: [], closing: '' },
      optionalPrayer: '',
      whatsappSummary: 'Confía antes de dar el siguiente paso.',
    })
  );
  assert.equal(validJson?.tone, 'guia');

  const invalidToneJson = parseAndSanitizeReflectionJson(
    JSON.stringify({
      intent: 'consuelo',
      tone: 'emocion_inventada',
      greeting: 'Hola.',
      references: [],
      reflection: 'Un momento de respiro hoy.',
      practicalStep: '',
      outline: { title: '', hook: '', points: [], closing: '' },
      optionalPrayer: '',
      whatsappSummary: 'Un respiro para hoy.',
    })
  );
  assert.ok(invalidToneJson, 'Un tone inválido no debe romper el parseo');
  assert.equal(invalidToneJson.tone, undefined);

  assert.equal(normalizeToneId('GUÍA'), 'guia');
  assert.equal(normalizeToneId('desconocido'), undefined);

  // Señal secundaria `tone` desempatando texto neutro
  const withServerTone = detectWordTone({
    reference: 'Génesis 1:1',
    verseText: 'En el principio creó Dios los cielos y la tierra.',
    tone: 'gratitud',
  });
  assert.equal(withServerTone.id, 'gratitud');

  // Evidencia local fuerte domina aunque el servidor mande `tone: "general"` o una señal contraria leve
  const strongLocal = detectWordTone({
    tone: 'general',
    reflection:
      'Tender un puente en casa, dejar el orgullo a un lado y cerrar viejas heridas abre una segunda oportunidad.',
  });
  assert.equal(strongLocal.id, 'amor');
});

test('WT8. WhatsApp y Estado usan el tono semántico implícito sin filtrar debug ni texto privado', () => {
  const implicitPayload: PublicSharePayload = {
    reference: 'Proverbios 3:5',
    verseText: 'Confía en el Señor de todo corazón, y no en tu propia inteligencia.',
    shortReflection:
      'No necesitas ver el mapa entero del año; basta con dar el siguiente paso sin prisa antes de elegir rumbo.',
    whatsappSummary: 'Antes de decidir, busca luz para el paso de hoy.',
    siteUrl: 'https://espacio-de-paz.vercel.app/?debug=1',
  };

  const wa = buildWhatsAppChatText(implicitPayload);
  assert.match(wa, /^🧭 \*Espacio de Paz\*/);
  assert.match(wa, /— Proverbios 3:5(?:\n|$)/);
  assert.match(wa, /Antes de decidir, busca luz para el paso de hoy\./);
  assert.match(wa, /Que tengas claridad en tu camino\. 💡/);
  assert.match(wa, /\n\nhttps:\/\/espacio-de-paz\.vercel\.app$/);
  assert.equal(/ONBV|\?debug=|Origen:|debugError/i.test(wa), false);

  const caption = buildStatusCaptionText(implicitPayload);
  assert.equal(caption, '🧭 Proverbios 3:5 · espacio-de-paz.vercel.app');
  assert.equal(caption.includes('\n'), false);
  assert.ok(caption.length <= 58);
  assert.equal(/ONBV|\?debug=|Origen:|debugError/i.test(caption), false);
});

test('WT9. Isaías 40:31 ("renovarán sus fuerzas" / "cuando se agotan tus fuerzas") clasifica como fuerza y NO guia', () => {
  const isa4031Payload: PublicSharePayload = {
    reference: 'Isaías 40:31',
    verseText:
      'Pero los que esperan en el Señor renovarán sus fuerzas: emprenderán vuelo como si tuvieran alas de águilas, correrán y no se cansarán, caminarán y no desfallecerán.',
    shortReflection:
      'Justo antes de este versículo, Isaías dice que hasta los jóvenes más fuertes se cansan y tropiezan. Por eso el secreto no está en apretar más los dientes, sino en aprender a esperar y apoyarse en Dios.',
    whatsappSummary:
      'Cuando se agotan tus fuerzas, confiar en Dios te renueva para dar el siguiente paso.',
    intent: 'estudio',
    siteUrl: 'https://espacio-de-paz.vercel.app',
  };

  const detected = detectWordTone({
    reference: isa4031Payload.reference,
    verseText: isa4031Payload.verseText,
    reflection: isa4031Payload.shortReflection,
    whatsappSummary: isa4031Payload.whatsappSummary,
    intent: isa4031Payload.intent,
  });
  assert.equal(detected.id, 'fuerza');
  assert.equal(detected.primaryEmoji, '💪');
  assert.equal(detected.closingPrompt, 'Un paso a la vez, no estás solo/a.');

  // También como versículo suelto sin reflexión
  const standaloneIsa4031 = detectWordTone({
    reference: 'Isaías 40:31',
    verseText: isa4031Payload.verseText,
  });
  assert.equal(standaloneIsa4031.id, 'fuerza');

  const wa = buildWhatsAppChatText(isa4031Payload);
  assert.match(wa, /^💪 \*Espacio de Paz\*/);
  assert.match(wa, /Un paso a la vez, no estás solo\/a\. 🌅/);

  const caption = buildStatusCaptionText(isa4031Payload);
  assert.equal(caption, '💪 Isaías 40:31 · espacio-de-paz.vercel.app');
});
