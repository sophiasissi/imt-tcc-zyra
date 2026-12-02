import { useState } from 'react';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { ZyraPopupConfig } from '../components/ZyraPopup';
import { useAuth } from '../contexts/AuthContext';
import { RootStackParamList } from '../navigation/AppNavigator';
import {
  concluirLoginGoogle,
  EmailJaTemContaError,
} from '../services/concluirLoginGoogle';
import { ContaGoogle, entrarComGoogle } from '../services/loginGoogle';

type Navegacao = NativeStackNavigationProp<RootStackParamList>;

/**
 * O botão do Google, igual no login e no cadastro: abre o Google, entra na
 * conta (ou cria a conta nova) e leva a pessoa para o lugar certo.
 *
 * versaoTermosAceita: só o cadastro passa (a pessoa marcou o aceite). Sem ela,
 * uma conta nova vai para o cadastro aceitar os Termos, levando os tokens
 * para não pedir o Google de novo (contaJaObtida).
 */
export function useEntrarComGoogle(navigation: Navegacao) {
  const { signIn } = useAuth();
  const [entrando, setEntrando] = useState(false);
  const [popup, setPopup] = useState<ZyraPopupConfig | null>(null);

  async function entrar(
    versaoTermosAceita?: string,
    contaJaObtida?: ContaGoogle,
  ) {
    if (entrando) {
      return;
    }

    try {
      setEntrando(true);

      let conta = contaJaObtida;

      if (!conta) {
        const resultado = await entrarComGoogle();

        if (resultado.status === 'CANCELADO') {
          return;
        }

        conta = resultado;
      }

      const destino = await concluirLoginGoogle(
        conta,
        versaoTermosAceita,
        signIn,
      );

      if (destino.tipo === 'HOME') {
        navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
        return;
      }

      if (destino.tipo === 'PERFIL') {
        navigation.reset({
          index: 0,
          routes: [
            {
              name: 'RegisterWelcome',
              params: { firstName: destino.primeiroNome },
            },
          ],
        });
        return;
      }

      navigation.navigate('RegisterStart', { contaGoogle: destino.conta });
    } catch (error) {
      if (error instanceof EmailJaTemContaError) {
        const { email } = error;

        setPopup({
          variant: 'warning',
          title: 'Este e-mail já tem conta',
          message: error.message,
          buttonText: 'Entrar com e-mail',
          onConfirm: () => {
            setPopup(null);
            navigation.reset({
              index: 1,
              routes: [{ name: 'Intro' }, { name: 'Login', params: { email } }],
            });
          },
        });
        return;
      }

      console.error('[Google] Falha ao entrar:', error);

      setPopup({
        variant: 'error',
        title: 'Não foi possível entrar com o Google',
        message:
          error instanceof Error
            ? error.message
            : 'Tente novamente em alguns instantes.',
        buttonText: 'Entendi',
      });
    } finally {
      setEntrando(false);
    }
  }

  return { entrar, entrando, popup, fecharPopup: () => setPopup(null) };
}
