import { StoredAuthTokens } from './authStorage';
import { ApiError, apiRequest } from './api';
import { ContaGoogle } from './loginGoogle';
import type { UserProfile } from '../contexts/AuthContext';

/** Para onde a tela leva a pessoa depois do login com Google. */
export type DestinoGoogle =
  /** Conta pronta: vai para a Home. */
  | { tipo: 'HOME' }
  /** Conta nova ou cadastro interrompido: segue para as perguntas do perfil. */
  | { tipo: 'PERFIL'; primeiroNome: string }
  /** Conta nova vinda do login: precisa aceitar os Termos antes de criar. */
  | { tipo: 'ACEITAR_TERMOS'; conta: ContaGoogle };

/** O e-mail do Google já tem uma conta com senha no ZYRA. */
export class EmailJaTemContaError extends Error {
  constructor(readonly email: string) {
    super(
      'Este e-mail já tem uma conta no ZYRA criada com senha. Entre com seu e-mail e senha.',
    );
    this.name = 'EmailJaTemContaError';
    Object.setPrototypeOf(this, EmailJaTemContaError.prototype);
  }
}

type SignIn = (tokens: StoredAuthTokens, user: UserProfile) => Promise<void>;

/**
 * Depois que o Google devolveu os tokens: entra na conta que já existe ou cria
 * o perfil da conta nova.
 *
 * A conta nova só é criada com o aceite dos Termos (versaoTermosAceita), como
 * no cadastro por e-mail; sem ele, a tela leva a pessoa ao aceite. O perfil é
 * criado já aqui, antes das perguntas, para o aceite ficar gravado e para o
 * e-mail repetido aparecer logo, e não no fim do cadastro.
 */
export async function concluirLoginGoogle(
  conta: ContaGoogle,
  versaoTermosAceita: string | undefined,
  signIn: SignIn,
): Promise<DestinoGoogle> {
  const { tokens } = conta;

  try {
    const perfil = await buscarPerfil(tokens.accessToken);

    await signIn(tokens, perfil);

    // Cadastro interrompido (fechou o app nas perguntas): retoma de onde parou.
    return perfil.dataNascimento
      ? { tipo: 'HOME' }
      : {
          tipo: 'PERFIL',
          primeiroNome: primeiroNome(perfil.nome, conta.email),
        };
  } catch (error) {
    if (!(error instanceof ApiError) || !error.isNotFound) {
      throw error;
    }
  }

  if (!versaoTermosAceita) {
    return { tipo: 'ACEITAR_TERMOS', conta };
  }

  if (!conta.email) {
    throw new Error(
      'O Google não informou o e-mail desta conta. Tente com outra conta ou cadastre-se com e-mail.',
    );
  }

  const nome = conta.nome ?? conta.email.split('@')[0];

  try {
    await apiRequest<UserProfile>('/auth/register-profile', {
      method: 'POST',
      token: tokens.accessToken,
      body: JSON.stringify({ nome, email: conta.email, versaoTermosAceita }),
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      throw new EmailJaTemContaError(conta.email);
    }

    throw error;
  }

  const perfil = await buscarPerfil(tokens.accessToken);

  await signIn(tokens, perfil);

  return {
    tipo: 'PERFIL',
    primeiroNome: primeiroNome(perfil.nome, conta.email),
  };
}

function buscarPerfil(accessToken: string) {
  return apiRequest<UserProfile>('/users/me', {
    method: 'GET',
    token: accessToken,
  });
}

function primeiroNome(nome: string | null, email: string | null) {
  return nome?.trim().split(/\s+/)[0] || email?.split('@')[0] || '';
}
