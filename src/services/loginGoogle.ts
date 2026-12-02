import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';

import { StoredAuthTokens } from './authStorage';

/**
 * Login com Google pelo Cognito (login gerenciado, o antigo Hosted UI).
 *
 * O app abre a página do Cognito já no Google (`identity_provider=Google`); a
 * pessoa escolhe a conta, e o Cognito devolve um código para o endereço de
 * retorno do app. O app troca o código pelos tokens com PKCE (o app client
 * não tem segredo). Os tokens são do mesmo user pool do login por e-mail:
 * o back, a visão e a renovação aceitam os dois sem diferença.
 *
 * O escopo aws.cognito.signin.user.admin é obrigatório: sem ele, o Cognito
 * recusa o token nas chamadas em nome do usuário (a visão confere o login com
 * o GetUser, o logout usa o GlobalSignOut e a exclusão, o DeleteUser).
 *
 * Endereço de retorno: no Expo Go é exp://<IP do computador>:8081/--/login-google
 * (muda com a rede); num build próprio, zyra://login-google. Os dois precisam
 * estar cadastrados no app client do Cognito ("Allowed callback URLs").
 */

// Fecha a aba do navegador quando o Cognito devolve para o app (no web).
WebBrowser.maybeCompleteAuthSession();

const DOMINIO = process.env.EXPO_PUBLIC_COGNITO_DOMAIN?.trim().replace(
  /\/+$/,
  '',
);
const CLIENT_ID = process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID?.trim();

const ESCOPOS = ['openid', 'email', 'profile', 'aws.cognito.signin.user.admin'];

export function loginGoogleConfigurado() {
  return Boolean(DOMINIO && CLIENT_ID);
}

/** O endereço que precisa estar cadastrado no Cognito para este aparelho. */
export function enderecoDeRetorno() {
  return AuthSession.makeRedirectUri({ scheme: 'zyra', path: 'login-google' });
}

export type ContaGoogle = {
  tokens: StoredAuthTokens;
  email: string | null;
  nome: string | null;
};

export type ResultadoGoogle =
  | ({ status: 'OK' } & ContaGoogle)
  | { status: 'CANCELADO' };

/**
 * Abre o login do Google e devolve os tokens. CANCELADO quando a pessoa fecha
 * a página; erro (com mensagem para a tela) quando algo falha no caminho.
 */
export async function entrarComGoogle(): Promise<ResultadoGoogle> {
  if (!DOMINIO || !CLIENT_ID) {
    throw new Error(
      'O login com Google não está configurado neste aparelho. Entre com e-mail e senha.',
    );
  }

  const discovery = {
    authorizationEndpoint: `${DOMINIO}/oauth2/authorize`,
    tokenEndpoint: `${DOMINIO}/oauth2/token`,
  };
  const redirectUri = enderecoDeRetorno();

  // É este endereço que precisa estar nas "Allowed callback URLs" do Cognito.
  // Se o Cognito mostrar "redirect_mismatch", cadastre o que aparece aqui.
  console.log('[Google] Endereço de retorno:', redirectUri);

  const pedido = new AuthSession.AuthRequest({
    clientId: CLIENT_ID,
    redirectUri,
    responseType: AuthSession.ResponseType.Code,
    usePKCE: true,
    scopes: ESCOPOS,
    extraParams: { identity_provider: 'Google' },
  });

  // Sessão efêmera (iOS): o navegador não guarda a sessão do Google, então
  // depois de sair a próxima entrada deixa escolher outra conta.
  const resultado = await pedido.promptAsync(discovery, {
    preferEphemeralSession: true,
  });

  if (resultado.type === 'cancel' || resultado.type === 'dismiss') {
    return { status: 'CANCELADO' };
  }

  if (resultado.type !== 'success') {
    const detalhe =
      resultado.type === 'error'
        ? (resultado.params.error_description ?? resultado.error?.message)
        : null;

    console.error('[Google] Login não concluído:', resultado.type, detalhe);

    throw new Error('Não foi possível entrar com o Google. Tente novamente.');
  }

  const resposta = await AuthSession.exchangeCodeAsync(
    {
      clientId: CLIENT_ID,
      code: resultado.params.code,
      redirectUri,
      extraParams: { code_verifier: pedido.codeVerifier ?? '' },
    },
    discovery,
  );

  if (!resposta.idToken || !resposta.refreshToken) {
    throw new Error(
      'O Google não devolveu a sessão completa. Tente novamente.',
    );
  }

  const expiresIn = resposta.expiresIn ?? 3600;
  const dados = lerToken(resposta.idToken);

  return {
    status: 'OK',
    tokens: {
      accessToken: resposta.accessToken,
      idToken: resposta.idToken,
      refreshToken: resposta.refreshToken,
      expiresIn,
      tokenType: resposta.tokenType ?? 'Bearer',
      expiresAt: Date.now() + expiresIn * 1000,
    },
    email: texto(dados.email)?.toLowerCase() ?? null,
    nome: texto(dados.name) ?? texto(dados.given_name) ?? null,
  };
}

/** A conta entrou pelo Google (usuário "google_<id>" no Cognito). */
export function eContaGoogle(accessToken: string | null | undefined) {
  if (!accessToken) {
    return false;
  }

  return /^google_/i.test(texto(lerToken(accessToken).username) ?? '');
}

function texto(valor: unknown) {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : null;
}

/** Conteúdo (payload) de um JWT, sem conferir a assinatura: o back confere. */
function lerToken(token: string): Record<string, unknown> {
  try {
    const parte = token.split('.')[1] ?? '';
    const json = decodificarUtf8(base64ParaBytes(parte));
    const conteudo: unknown = JSON.parse(json);

    return conteudo && typeof conteudo === 'object'
      ? (conteudo as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

const ALFABETO =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 ou base64url (o do JWT) em bytes. */
function base64ParaBytes(base64: string) {
  const limpo = base64.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const bytes: number[] = [];
  let acumulado = 0;
  let bits = 0;

  for (const caractere of limpo) {
    const valor = ALFABETO.indexOf(caractere);

    if (valor < 0) {
      throw new Error('base64 inválido');
    }

    acumulado = (acumulado << 6) | valor;
    bits += 6;

    if (bits >= 8) {
      bits -= 8;
      bytes.push((acumulado >> bits) & 0xff);
    }
  }

  return bytes;
}

/** Bytes UTF-8 em texto (o nome pode ter acento). */
function decodificarUtf8(bytes: number[]) {
  return decodeURIComponent(
    bytes.map((byte) => `%${byte.toString(16).padStart(2, '0')}`).join(''),
  );
}
