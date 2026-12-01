import { Platform } from 'react-native';
import * as Location from 'expo-location';

/**
 * Localização aproximada para a previsão do tempo do chat. O back usa só para
 * consultar o clima; nada é salvo.
 *
 * Sem ela, o look sai sem previsão (30/11/2026: no pedido de academia, o GPS
 * não respondeu e o chat perguntou "frio ou calor?"). Por isso o chat tenta de
 * tudo antes de desistir, sempre pelos pop-ups do próprio sistema:
 *   1. ao abrir o chat, já pede a permissão e aquece o GPS (`prepararLocalizacao`);
 *   2. localização do aparelho desligada: no Android, o pop-up do sistema que
 *      liga a localização; no iPhone não existe esse pop-up, só os Ajustes;
 *   3. permissão ainda não decidida: o pop-up de permissão do sistema;
 *   4. a última posição conhecida (até 6 h; para o clima, a cidade basta);
 *   5. o GPS, com até 10 s.
 * Quando nada disso dá certo, o resultado diz o motivo, e o chat mostra o
 * aviso certo (Ajustes ou tentar de novo).
 */
export type Localizacao = { latitude: number; longitude: number };

export type ResultadoLocalizacao =
  | { status: 'OK'; localizacao: Localizacao }
  /** A pessoa recusou, e o sistema não deixa perguntar de novo: só nos Ajustes. */
  | { status: 'NEGADA' }
  /** A localização do aparelho está desligada (e o pop-up do sistema não ligou). */
  | { status: 'DESLIGADA' }
  /** Permissão dada, mas o GPS não respondeu a tempo. */
  | { status: 'SEM_SINAL' };

// Para o clima, a mesma cidade serve por horas.
const VALIDADE_MS = 30 * 60_000;
const ULTIMA_CONHECIDA_MAX_MS = 6 * 60 * 60_000;
// A primeira posição do GPS pode demorar; o chat já mostra "Gerando um look...".
const TEMPO_LIMITE_MS = 10_000;

let ultima: { valor: Localizacao; em: number } | null = null;
// Um pedido de cada vez: o envio aproveita o que começou ao abrir o chat.
let emAndamento: Promise<ResultadoLocalizacao> | null = null;

// ~1 km de precisão: basta para o clima e não envia o endereço exato.
function arredondar(coords: {
  latitude: number;
  longitude: number;
}): Localizacao {
  return {
    latitude: Math.round(coords.latitude * 100) / 100,
    longitude: Math.round(coords.longitude * 100) / 100,
  };
}

function comTempoLimite<T>(promessa: Promise<T>) {
  return Promise.race([
    promessa,
    new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), TEMPO_LIMITE_MS),
    ),
  ]);
}

function guardar(coords: { latitude: number; longitude: number }) {
  ultima = { valor: arredondar(coords), em: Date.now() };
  return { status: 'OK' as const, localizacao: ultima.valor };
}

async function localizacaoLigada() {
  if (await Location.hasServicesEnabledAsync()) {
    return true;
  }

  // Android: pop-up do sistema "Ativar a localização?". Recusado, ele lança.
  if (Platform.OS === 'android') {
    try {
      await Location.enableNetworkProviderAsync();
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

async function buscar(): Promise<ResultadoLocalizacao> {
  try {
    if (!(await localizacaoLigada())) {
      return { status: 'DESLIGADA' };
    }

    let permissao = await Location.getForegroundPermissionsAsync();

    if (!permissao.granted && permissao.canAskAgain) {
      // Pop-up de permissão do sistema.
      permissao = await Location.requestForegroundPermissionsAsync();
    }

    if (!permissao.granted) {
      return { status: 'NEGADA' };
    }

    const conhecida = await Location.getLastKnownPositionAsync({
      maxAge: ULTIMA_CONHECIDA_MAX_MS,
    });

    if (conhecida) {
      return guardar(conhecida.coords);
    }

    const atual = await comTempoLimite(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }),
    );

    if (atual) {
      return guardar(atual.coords);
    }

    // Sem resposta do GPS: vale a última desta sessão, se for recente o bastante.
    if (ultima && Date.now() - ultima.em < ULTIMA_CONHECIDA_MAX_MS) {
      return { status: 'OK', localizacao: ultima.valor };
    }

    return { status: 'SEM_SINAL' };
  } catch (error) {
    console.error('[Localização] Não foi possível obter a localização:', error);
    return { status: 'SEM_SINAL' };
  }
}

/** A localização para o pedido do chat, ou o motivo de não ter. */
export function obterLocalizacao(): Promise<ResultadoLocalizacao> {
  if (ultima && Date.now() - ultima.em < VALIDADE_MS) {
    return Promise.resolve({ status: 'OK', localizacao: ultima.valor });
  }

  if (!emAndamento) {
    emAndamento = buscar().finally(() => {
      emAndamento = null;
    });
  }

  return emAndamento;
}

/**
 * Chamada ao abrir o chat: o pop-up de permissão aparece antes de a pessoa
 * digitar, e o GPS já está pronto quando ela enviar.
 */
export function prepararLocalizacao() {
  void obterLocalizacao();
}
