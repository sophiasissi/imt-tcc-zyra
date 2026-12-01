/* eslint-disable react-hooks/refs, react-hooks/immutability --
 * Esta tela é toda feita de animações (Animated) e gestos (PanResponder) que
 * são criados uma vez só e leem refs dentro dos callbacks de gesto e de
 * animação, nunca no render. As regras do React Compiler não conseguem ver
 * essa diferença e acusam o padrão inteiro da tela, que já existia antes.
 */
import React from 'react';
import {
  Animated,
  AppState,
  BackHandler,
  Dimensions,
  Easing,
  Keyboard,
  KeyboardEvent,
  Linking,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';

import { ClosetItemCard } from '../components/ClosetItemCard';
import { cabeNaColagem, LookColagem } from '../components/LookColagem';
import { PecaExpandida } from '../components/PecaExpandida';
import { ZyraPopup } from '../components/ZyraPopup';
import { useAuth } from '../contexts/AuthContext';
import { RootStackParamList } from '../navigation/AppNavigator';
import { ApiError } from '../services/api';
import {
  Localizacao,
  obterLocalizacao,
  prepararLocalizacao,
  ResultadoLocalizacao,
} from '../services/localizacao';
import {
  MensagemHistorico,
  PecaDoLook,
  salvarLook,
  sugerirLook,
} from '../services/looksApi';
import { Ocasiao } from '../services/pecasApi';
import { theme } from '../styles/theme';
import ZyraAvatar from '../../assets/images/zyrabola.svg';

type Props = NativeStackScreenProps<RootStackParamList, 'Chat'>;

type Message = {
  id: string;
  author: 'user' | 'zyra';
  text: string;
};

const COLLAPSED_PANEL_HEIGHT = 320;

// Painel do chat: duração fixa e desaceleração suave. A mola anterior parecia
// travar no começo e disparar no fim.
const PANEL_ANIMATION_MS = 260;
const PANEL_EASING = Easing.out(Easing.cubic);

// Curva aproximada do teclado do iOS, para o campo de texto subir junto com ele.
const KEYBOARD_EASING = Easing.bezier(0.38, 0.7, 0.125, 1);

// Margens laterais da caixa de texto: na Home ela é mais estreita; no chat,
// alarga com a mesma animação do painel (e volta ao sair).
const HOME_INPUT_INSET = 52;
const CHAT_INPUT_INSET = 24;

// Quantas peças dos últimos looks o back evita repetir.
const PECAS_RECENTES = 12;

// Área das fotos do look: abaixo do cabeçalho e acima do chat recolhido.
const HEADER_HEIGHT = 104;
// Barra do look (voltar + título): afastada do logo da Home e das fotos.
const LOOK_HEADER_TOP = 14;
const BACK_BUTTON_SIZE = 36;
const LOOK_AREA_TOP = HEADER_HEIGHT + LOOK_HEADER_TOP + BACK_BUTTON_SIZE + 16;
const LOOK_AREA_SIDE = 16;
const LOOK_GRID_GAP = 10;

// Altura da barra de arraste e distância do campo de texto até o fim da tela.
const DRAG_HANDLE_HEIGHT = 64;
const INPUT_BOTTOM_GAP = 54;
const EXPANDED_PANEL_TOP = 115;

// Quantas mensagens anteriores vão junto, para o back entender respostas curtas.
const MENSAGENS_DE_CONTEXTO = 6;

// Mensagens da pessoa que vão para o back criar o título do look salvo: as
// últimas, para um ajuste ("troca a calça") manter o evento do pedido.
const MENSAGENS_DO_PEDIDO = 3;

type DialogoSalvar =
  | { tipo: 'pergunta' }
  /**
   * podeTentarDeNovo: false quando repetir não adianta (404: uma peça do look
   * foi excluída enquanto o chat estava aberto). Aí só resta sair.
   */
  | { tipo: 'erro'; mensagem: string; podeTentarDeNovo: boolean }
  /**
   * O look já estava na galeria (num pop-up, porque um aviso discreto passava
   * despercebido). saindo: veio do "Salvar este look?" da saída; depois
   * do OK, volta para a Home.
   */
  | { tipo: 'jaSalvo'; saindo: boolean };

type MotivoSemLocalizacao = Exclude<ResultadoLocalizacao['status'], 'OK'>;

// Textos do aviso de localização, pelo motivo. NEGADA e DESLIGADA só se
// resolvem nos Ajustes (o sistema não mostra o pop-up de novo); SEM_SINAL é o
// GPS que não respondeu, e vale tentar outra vez.
const AVISO_LOCALIZACAO: Record<
  MotivoSemLocalizacao,
  { titulo: string; mensagem: string; botao: string }
> = {
  NEGADA: {
    titulo: 'Libere a localização',
    mensagem:
      'Para conferir a previsão do tempo e acertar o look no clima, a Zyra precisa da sua localização aproximada. Ative a localização do app nos Ajustes.',
    botao: 'Abrir Ajustes',
  },
  DESLIGADA: {
    titulo: 'Localização desligada',
    mensagem:
      Platform.OS === 'ios'
        ? 'A localização do iPhone está desligada. Ligue em Ajustes > Privacidade e Segurança > Serviços de Localização para a Zyra conferir a previsão do tempo do seu look.'
        : 'A localização do celular está desligada. Ligue para a Zyra conferir a previsão do tempo do seu look.',
    botao: 'Abrir Ajustes',
  },
  SEM_SINAL: {
    titulo: 'Não encontrei sua localização',
    mensagem:
      'O GPS não respondeu a tempo. Quer tentar de novo para eu conferir a previsão do tempo do seu look?',
    botao: 'Tentar de novo',
  },
};

/**
 * Abre os Ajustes do app e espera a pessoa voltar. Se o app nem sair da
 * frente (Ajustes não abriu), segue depois de 1,5 s, sem travar o envio.
 */
function abrirAjustesEEsperarVolta() {
  return new Promise<void>((resolve) => {
    let saiu = false;
    let terminou = false;
    const terminar = () => {
      if (terminou) return;
      terminou = true;
      assinatura.remove();
      resolve();
    };
    const assinatura = AppState.addEventListener('change', (estado) => {
      if (estado !== 'active') {
        saiu = true;
        return;
      }
      if (saiu) terminar();
    });

    Linking.openSettings().catch(terminar);
    setTimeout(() => {
      if (!saiu) terminar();
    }, 1_500);
  });
}

const TITULO_JA_SALVO = 'Esse look já está salvo';
const MENSAGEM_JA_SALVO =
  'Ele já estava na sua Galeria de Looks. Coloquei ele no topo para você achar mais fácil.';

const ERRO_PADRAO =
  'Não consegui montar o look agora. Tente de novo em instantes.';

/** Área inteira acima do chat, para a colagem do look. */
function areaDoLookNoChat(screenWidth: number, screenHeight: number) {
  return {
    largura: screenWidth - LOOK_AREA_SIDE * 2,
    altura: Math.max(
      screenHeight - LOOK_AREA_TOP - COLLAPSED_PANEL_HEIGHT - 10,
      240,
    ),
  };
}

export function ChatScreen({ navigation, route }: Props) {
  // Armário aberto na Home: o painel já está no topo. O chat nasce ali mesmo e
  // só troca o conteúdo, sem a barra branca subir ou descer.
  const startsExpanded = route.params?.armarioAberto ?? false;

  // Mantém a altura original da tela para o painel não mudar de posição
  // quando o teclado aparecer. Apenas o input sobe com o teclado.
  const screenHeight = React.useRef(Dimensions.get('window').height).current;
  const screenWidth = React.useRef(Dimensions.get('window').width).current;
  const expandedPanelHeight = screenHeight - EXPANDED_PANEL_TOP;
  const collapsedTranslateY = expandedPanelHeight - COLLAPSED_PANEL_HEIGHT;

  const panelTranslateY = React.useRef(
    new Animated.Value(startsExpanded ? 0 : collapsedTranslateY),
  ).current;
  const inputBottom = React.useRef(new Animated.Value(30)).current;
  const inputInset = React.useRef(new Animated.Value(HOME_INPUT_INSET)).current;
  const conversationOpacity = React.useRef(new Animated.Value(0)).current;
  const resultOpacity = React.useRef(new Animated.Value(0)).current;

  const homePanelPosition = startsExpanded ? 0 : collapsedTranslateY;
  const currentPanelPosition = React.useRef(homePanelPosition);
  const dragStartPosition = React.useRef(homePanelPosition);
  const wasDragged = React.useRef(false);
  const exitGestureTriggered = React.useRef(false);
  const expandedState = React.useRef(false);
  // Lido dentro do PanResponder, que é criado uma vez só e não vê o estado novo.
  const isLookReadyRef = React.useRef(false);
  const messagesScrollRef =
    React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const inputRef = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const recentPecaIds = React.useRef<string[]>([]);
  const messagesScrollY = React.useRef(0);
  const messagesViewportHeight = React.useRef(0);
  const messagesContentHeight = React.useRef(0);
  const isKeyboardVisible = React.useRef(false);
  const isClosing = React.useRef(false);
  const isMounted = React.useRef(true);
  // Pedido e ocasião do look na tela, guardados para o momento de salvar. O
  // back transforma o pedido num título curto ("Casamento à noite").
  const lookPedido = React.useRef<string | null>(null);
  const lookOcasiao = React.useRef<Ocasiao | null>(null);
  // O look na tela já foi salvo pela conversa ("sim" para "Quer salvar esse
  // look?"): aí a seta de voltar não pergunta de novo.
  const lookJaSalvo = React.useRef(false);
  // A pessoa respondeu "não" para salvar o look na tela: a seta de voltar
  // também não pergunta de novo. Volta a falso com um look novo.
  const salvarRecusado = React.useRef(false);

  const { tokens } = useAuth();
  const accessToken = tokens?.accessToken ?? null;

  const [inputText, setInputText] = React.useState('');
  // Entre o envio e a resposta, o campo fica bloqueado: uma mudança de texto
  // nesse intervalo é o iOS devolvendo a mensagem enviada (ver handleChangeText).
  const enviandoRef = React.useRef(false);
  const [isGenerating, setIsGenerating] = React.useState(false);
  const [isLookReady, setIsLookReady] = React.useState(false);
  const [lookPecas, setLookPecas] = React.useState<PecaDoLook[]>([]);
  // Peça do look tocada: abre ampliada, como no armário da Home.
  const [pecaAberta, setPecaAberta] = React.useState<PecaDoLook | null>(null);
  const [dialogoSalvar, setDialogoSalvar] =
    React.useState<DialogoSalvar | null>(null);
  const [isSalvando, setIsSalvando] = React.useState(false);
  const [isPanelExpanded, setIsPanelExpanded] = React.useState(true);
  // O campo de texto cresce com o texto; a lista de mensagens abre espaço para ele.
  const [inputHeight, setInputHeight] = React.useState(56);
  // Com o teclado aberto, a conversa ganha esse espaço a mais no fim, para
  // as últimas mensagens subirem junto com a caixa de texto.
  const [keyboardHeight, setKeyboardHeight] = React.useState(0);
  // A conversa só rola quando não cabe na tela. Rolagem ligada à toa faz o
  // iPhone tomar o gesto para si, e o painel não recolhe nem abre.
  const [isConversationScrollable, setIsConversationScrollable] =
    React.useState(false);
  const [messages, setMessages] = React.useState<Message[]>([
    {
      id: 'initial-question',
      author: 'zyra',
      text: 'Qual a ocasião para hoje?',
    },
  ]);
  // Aviso de localização: aparece só quando os pop-ups do
  // sistema não resolvem. O envio fica esperando a escolha da pessoa.
  const [avisoLocalizacao, setAvisoLocalizacao] =
    React.useState<MotivoSemLocalizacao | null>(null);
  const respostaDoAvisoLocalizacao = React.useRef<
    ((localizacao: Localizacao | null) => void) | null
  >(null);
  // "Continuar sem" vale para o resto da conversa: o aviso não volta.
  const seguiuSemLocalizacao = React.useRef(false);

  // Ao abrir o chat: o pop-up de permissão do sistema aparece antes de a
  // pessoa digitar, e o GPS já está pronto quando ela enviar.
  React.useEffect(() => {
    prepararLocalizacao();

    // Chat fechado com o aviso aberto: o envio que esperava não fica parado.
    const aoSair = respostaDoAvisoLocalizacao;
    return () => {
      aoSair.current?.(null);
      aoSair.current = null;
    };
  }, []);

  /**
   * A localização para o pedido. Se o sistema não a deu, mostra o aviso com o
   * caminho certo (Ajustes ou tentar de novo) e espera a escolha; o look só
   * sai sem previsão quando a pessoa escolhe "Continuar sem".
   */
  const garantirLocalizacao = async (): Promise<Localizacao | null> => {
    const resultado = await obterLocalizacao();

    if (resultado.status === 'OK') {
      return resultado.localizacao;
    }

    if (seguiuSemLocalizacao.current || !isMounted.current) {
      return null;
    }

    return new Promise((resolve) => {
      respostaDoAvisoLocalizacao.current = resolve;
      setAvisoLocalizacao(resultado.status);
    });
  };

  const responderAvisoLocalizacao = (localizacao: Localizacao | null) => {
    setAvisoLocalizacao(null);
    if (!localizacao) seguiuSemLocalizacao.current = true;
    respostaDoAvisoLocalizacao.current?.(localizacao);
    respostaDoAvisoLocalizacao.current = null;
  };

  const tentarLocalizacaoDeNovo = async (abrirAjustes: boolean) => {
    setAvisoLocalizacao(null);

    if (abrirAjustes) {
      await abrirAjustesEEsperarVolta();
    }

    const resultado = await obterLocalizacao();
    responderAvisoLocalizacao(
      resultado.status === 'OK' ? resultado.localizacao : null,
    );
  };

  React.useEffect(() => {
    const listenerId = panelTranslateY.addListener(({ value }) => {
      currentPanelPosition.current = value;
    });

    return () => {
      panelTranslateY.removeListener(listenerId);
    };
  }, [panelTranslateY]);

  React.useEffect(() => {
    function moveInputAboveKeyboard(event: KeyboardEvent) {
      isKeyboardVisible.current = true;
      setKeyboardHeight(event.endCoordinates.height);
      Animated.timing(inputBottom, {
        toValue: event.endCoordinates.height + 16,
        duration: event.duration || 250,
        easing: KEYBOARD_EASING,
        useNativeDriver: false,
      }).start();
    }

    function resetInputPosition(event?: KeyboardEvent) {
      isKeyboardVisible.current = false;
      setKeyboardHeight(0);
      Animated.timing(inputBottom, {
        toValue: 30,
        duration: event?.duration || 250,
        easing: KEYBOARD_EASING,
        useNativeDriver: false,
      }).start();
    }

    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const keyboardShowListener = Keyboard.addListener(
      showEvent,
      moveInputAboveKeyboard,
    );
    const keyboardHideListener = Keyboard.addListener(
      hideEvent,
      resetInputPosition,
    );

    return () => {
      keyboardShowListener.remove();
      keyboardHideListener.remove();
    };
  }, [inputBottom]);

  React.useEffect(() => {
    isMounted.current = true;

    const frameId = requestAnimationFrame(() => {
      openChatPanel();

      // Quem tocou na caixa de texto da Home quer escrever: o teclado já abre
      // junto com o chat, sem precisar tocar de novo.
      inputRef.current?.focus();

      Animated.timing(inputInset, {
        toValue: CHAT_INPUT_INSET,
        duration: PANEL_ANIMATION_MS,
        easing: PANEL_EASING,
        useNativeDriver: false,
      }).start();

      Animated.timing(conversationOpacity, {
        toValue: 1,
        duration: 210,
        useNativeDriver: true,
      }).start();
    });

    return () => {
      cancelAnimationFrame(frameId);
      panelTranslateY.stopAnimation();
      inputBottom.stopAnimation();

      isMounted.current = false;
    };
    // A animação inicial só deve executar quando a tela abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    const id = setTimeout(
      () => messagesScrollRef.current?.scrollToEnd({ animated: false }),
      50,
    );
    return () => clearTimeout(id);
  }, [isPanelExpanded]);

  function openChatPanel() {
    expandedState.current = true;
    setIsPanelExpanded(true);

    Animated.timing(panelTranslateY, {
      toValue: 0,
      duration: PANEL_ANIMATION_MS,
      easing: PANEL_EASING,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        currentPanelPosition.current = 0;
      }
    });
  }

  function collapseChatPanel() {
    expandedState.current = false;
    Keyboard.dismiss();

    Animated.timing(panelTranslateY, {
      toValue: collapsedTranslateY,
      duration: PANEL_ANIMATION_MS,
      easing: PANEL_EASING,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        currentPanelPosition.current = collapsedTranslateY;
        setIsPanelExpanded(false);
      }
    });
  }

  /**
   * Com um look na tela, a barra do chat só abre e fecha a conversa: sair e
   * apagar o look fica só com a seta de voltar. Antes do primeiro look, o
   * gesto continua voltando para a Home, como antes.
   */
  function toggleChatPanel() {
    if (expandedState.current) {
      collapseChatPanel();
    } else {
      openChatPanel();
    }
  }

  function showLookWithCollapsedChat() {
    enviandoRef.current = false;
    isLookReadyRef.current = true;
    setIsLookReady(true);
    setIsPanelExpanded(false);
    setIsGenerating(false);
    expandedState.current = false;
    Keyboard.dismiss();

    Animated.parallel([
      Animated.timing(resultOpacity, {
        toValue: 1,
        duration: 260,
        useNativeDriver: true,
      }),
      Animated.timing(panelTranslateY, {
        toValue: collapsedTranslateY,
        duration: PANEL_ANIMATION_MS,
        easing: PANEL_EASING,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) {
        currentPanelPosition.current = collapsedTranslateY;
      }
    });
  }

  /**
   * Seta de voltar (e botão voltar do Android). Com um look na tela, pergunta
   * antes se a pessoa quer guardá-lo na Galeria de Looks; sem look, só sai.
   */
  function handleVoltar() {
    if (isClosing.current) {
      return;
    }

    if (
      isLookReadyRef.current &&
      lookPecas.length > 0 &&
      !lookJaSalvo.current &&
      !salvarRecusado.current
    ) {
      Keyboard.dismiss();
      setDialogoSalvar({ tipo: 'pergunta' });
      return;
    }

    returnToHome();
  }

  async function handleSalvarLook() {
    if (!accessToken || isSalvando) {
      return;
    }

    setIsSalvando(true);

    try {
      const salvo = await salvarLook(
        {
          pecaIds: lookPecas.map((peca) => peca.id),
          pedido: lookPedido.current ?? undefined,
          ocasiao: lookOcasiao.current ?? undefined,
        },
        accessToken,
      );

      if (!isMounted.current) {
        return;
      }

      lookJaSalvo.current = true;

      if (salvo.jaEstavaSalvo) {
        // Avisa aqui, num pop-up, antes de sair; a Home não repete o aviso.
        setDialogoSalvar({ tipo: 'jaSalvo', saindo: true });
        return;
      }

      setDialogoSalvar(null);
      returnToHome({ lookSalvo: true });
    } catch (error) {
      console.error('[Chat] Falha ao salvar o look:', error);

      if (isMounted.current) {
        // Sem sair da tela: a pessoa decide entre tentar de novo e sair sem
        // salvar, em vez de perder o look sem perceber.
        const pecaSumiu = error instanceof ApiError && error.isNotFound;

        setDialogoSalvar({
          tipo: 'erro',
          mensagem:
            error instanceof ApiError
              ? error.message
              : 'Não foi possível salvar o look agora.',
          podeTentarDeNovo: !pecaSumiu,
        });
      }
    } finally {
      if (isMounted.current) {
        setIsSalvando(false);
      }
    }
  }

  function handleNaoSalvar() {
    setDialogoSalvar(null);
    returnToHome();
  }

  function handleFecharJaSalvo() {
    const saindo = dialogoSalvar?.tipo === 'jaSalvo' && dialogoSalvar.saindo;
    setDialogoSalvar(null);
    if (saindo) returnToHome();
  }

  // Lida pelo BackHandler, registrado uma vez só: aponta sempre para a versão
  // atual, que enxerga as peças do look na tela.
  const handleVoltarRef = React.useRef(handleVoltar);
  handleVoltarRef.current = handleVoltar;

  React.useEffect(() => {
    // Sem isto, o voltar do Android fechava o chat direto, sem animação e
    // sem oferecer salvar o look.
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        // Com a câmera aberta por cima do chat, o voltar é dela.
        if (!navigation.isFocused()) {
          return false;
        }

        handleVoltarRef.current();
        return true;
      },
    );

    return () => subscription.remove();
  }, [navigation]);

  function returnToHome({ lookSalvo = false, jaEstavaSalvo = false } = {}) {
    if (isClosing.current) {
      return;
    }

    isClosing.current = true;
    expandedState.current = false;
    Keyboard.dismiss();

    Animated.parallel([
      Animated.timing(inputInset, {
        toValue: HOME_INPUT_INSET,
        duration: PANEL_ANIMATION_MS,
        easing: PANEL_EASING,
        useNativeDriver: false,
      }),
      Animated.timing(panelTranslateY, {
        toValue: homePanelPosition,
        duration: PANEL_ANIMATION_MS,
        easing: PANEL_EASING,
        useNativeDriver: true,
      }),
      Animated.timing(conversationOpacity, {
        toValue: 0,
        duration: 130,
        useNativeDriver: true,
      }),
      Animated.timing(resultOpacity, {
        toValue: 0,
        duration: 130,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) {
        if (lookSalvo) {
          // A Home mostra o aviso de "look salvo" ao receber este parâmetro.
          navigation.popTo('Home', {
            lookSalvoEm: Date.now(),
            lookJaEstavaSalvo: jaEstavaSalvo,
          });
        } else {
          navigation.goBack();
        }
        return;
      }

      isClosing.current = false;
    });
  }

  // A lista rola até o fim sozinha; guarda a posição e se a conversa cabe na
  // área visível (que muda quando o painel abre ou recolhe). O onScroll nem
  // sempre dispara no scrollToEnd, então a posição é calculada aqui.
  function atualizarRolagemDaConversa() {
    const sobra =
      messagesContentHeight.current - messagesViewportHeight.current;
    messagesScrollY.current = Math.max(sobra, 0);
    setIsConversationScrollable(sobra > 1);
  }

  function podeAbrirArrastando() {
    const fimDaLista =
      messagesContentHeight.current - messagesViewportHeight.current;
    return (
      isLookReadyRef.current &&
      !expandedState.current &&
      messagesScrollY.current >= fimDaLista - 1
    );
  }

  // Chamada só durante o gesto: lê o estado atual do painel e da rolagem.
  function podeRecolherArrastando() {
    return expandedState.current && messagesScrollY.current <= 0;
  }

  // Mesmo comportamento para a barra de arraste e para o resto do painel.
  const panelGestures: Parameters<typeof PanResponder.create>[0] = {
    onPanResponderTerminationRequest: () => false,

    onPanResponderGrant: () => {
      wasDragged.current = false;
      exitGestureTriggered.current = false;
      panelTranslateY.stopAnimation();
      dragStartPosition.current = currentPanelPosition.current;
    },

    onPanResponderMove: (_, gestureState) => {
      if (isClosing.current || exitGestureTriggered.current) {
        return;
      }

      if (Math.abs(gestureState.dy) > 4) {
        wasDragged.current = true;
      }

      // Fecha o teclado assim que o gesto para baixo começa: se esperasse o
      // dedo soltar, o painel já teria descido e a caixa de texto ficava para trás.
      if (gestureState.dy > 12 && isKeyboardVisible.current) {
        Keyboard.dismiss();
      }

      const nextPosition = dragStartPosition.current + gestureState.dy;
      const limitedPosition = Math.max(
        0,
        Math.min(collapsedTranslateY, nextPosition),
      );

      // Antes do primeiro look, com o armário aberto na Home, o painel fica
      // parado: o gesto só fecha o chat e o conteúdo troca de volta.
      if (!(startsExpanded && !isLookReadyRef.current)) {
        panelTranslateY.setValue(limitedPosition);
      }

      // Sem look na tela, um gesto claro para baixo já volta para a Home.
      if (!isLookReadyRef.current && gestureState.dy > 18) {
        exitGestureTriggered.current = true;
        returnToHome();
      }
    },

    onPanResponderRelease: (_, gestureState) => {
      if (exitGestureTriggered.current || isClosing.current) {
        return;
      }

      const puxouParaBaixo = gestureState.dy > 0 || gestureState.vy > 0.25;

      if (isLookReadyRef.current) {
        if (!wasDragged.current) {
          toggleChatPanel();
        } else if (puxouParaBaixo) {
          collapseChatPanel();
        } else {
          openChatPanel();
        }
        return;
      }

      if (!wasDragged.current || puxouParaBaixo) {
        returnToHome();
        return;
      }

      openChatPanel();
    },

    onPanResponderTerminate: () => {
      if (isClosing.current) {
        return;
      }
      // Volta para onde estava: com look na tela, o painel pode estar recolhido.
      if (isLookReadyRef.current && !expandedState.current) {
        collapseChatPanel();
      } else {
        openChatPanel();
      }
    },
  };

  // Barra de arraste: qualquer toque ou arraste vale.
  const panelPanResponder = React.useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gestureState) =>
        Math.abs(gestureState.dy) > 2,
      ...panelGestures,
    }),
  ).current;

  // Resto do painel (área das mensagens): só assume o gesto quando ele é
  // claramente vertical e não serve para rolar a conversa — puxar para baixo
  // com a conversa no topo, ou puxar para cima com o chat recolhido.
  const panelBodyPanResponder = React.useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, gestureState) => {
        const vertical =
          Math.abs(gestureState.dy) > 10 &&
          Math.abs(gestureState.dy) > Math.abs(gestureState.dx) * 1.5;

        if (!vertical) {
          return false;
        }

        // Puxar para baixo recolhe o chat só se ele estiver aberto e a conversa
        // no topo; recolhido, o gesto rola o histórico.
        if (gestureState.dy > 0) {
          return podeRecolherArrastando();
        }

        // Para cima com o chat recolhido: primeiro a lista volta até a última
        // mensagem; só no fim dela o gesto abre o chat inteiro.
        return podeAbrirArrastando();
      },
      ...panelGestures,
    }),
  ).current;

  function replaceLoadingMessage(loadingId: string, text: string) {
    setMessages((currentMessages) =>
      currentMessages.map((message) =>
        // Troca o id "loading-" por um definitivo: o histórico que vai para o
        // back descarta as mensagens "loading-", e sem isso as respostas da
        // Zyra nunca chegavam lá (o "sim" para salvar não era entendido e a
        // previsão do tempo se repetia).
        message.id === loadingId
          ? { ...message, id: loadingId.replace('loading-', 'zyra-'), text }
          : message,
      ),
    );
  }

  // Cards do look em duas colunas, do maior tamanho que cabe acima do chat.
  const lookCardSize = React.useMemo(() => {
    const colunas = lookPecas.length > 1 ? 2 : 1;
    const linhas = Math.max(Math.ceil(lookPecas.length / colunas), 1);
    const largura =
      (screenWidth - LOOK_AREA_SIDE * 2 - LOOK_GRID_GAP * (colunas - 1)) /
      colunas;
    const alturaLivre =
      screenHeight -
      LOOK_AREA_TOP -
      COLLAPSED_PANEL_HEIGHT -
      10 -
      LOOK_GRID_GAP * (linhas - 1);
    const altura = Math.min(alturaLivre / linhas, largura * 1.35);

    return { width: Math.min(largura, altura), height: altura };
  }, [lookPecas.length, screenHeight, screenWidth]);

  const areaDoLook = areaDoLookNoChat(screenWidth, screenHeight);

  async function handleSend() {
    const normalizedText = inputText.trim();

    if (!normalizedText || isGenerating || !accessToken) {
      return;
    }

    // Contexto da conversa antes desta mensagem (sem as mensagens de "Gerando...").
    const historico: MensagemHistorico[] = messages
      .filter((message) => !message.id.startsWith('loading-'))
      .slice(-MENSAGENS_DE_CONTEXTO)
      .map((message) => ({
        autor: message.author === 'user' ? 'usuario' : 'zyra',
        // O back aceita até 500 caracteres; corta o começo e mantém a
        // pergunta do fim, que ele usa para entender um "sim".
        texto: message.text.slice(-500),
      }));

    const loadingId = `loading-${Date.now()}`;

    setMessages((currentMessages) => [
      ...currentMessages,
      {
        id: `user-${Date.now()}`,
        author: 'user',
        text: normalizedText,
      },
      {
        id: loadingId,
        author: 'zyra',
        text: 'Gerando um look...',
      },
    ]);

    // No iOS, um TextInput multilinha controlado às vezes reaparece com o texto
    // depois do envio; o clear() direto no campo garante que ele esvazie.
    enviandoRef.current = true;
    setInputText('');
    inputRef.current?.clear();
    setIsGenerating(true);
    Keyboard.dismiss();
    // Fechar o teclado confirma a autocorreção pendente, e o iOS manda o texto
    // de volta depois do clear() acima (a mensagem continuava no campo depois
    // de enviada). Limpa de novo quando o teclado já fechou.
    setTimeout(() => inputRef.current?.clear(), 150);

    try {
      // A previsão do tempo depende da localização: sem ela, o chat tenta
      // os pop-ups do sistema e, se preciso, mostra o aviso.
      const localizacao = await garantirLocalizacao();
      const resposta = await sugerirLook(
        {
          mensagem: normalizedText,
          historico,
          pecasAnteriores: lookPecas.map((peca) => peca.id),
          pecasRecentes: recentPecaIds.current,
          localizacao: localizacao ?? undefined,
          lookMostrado: lookPecas.length
            ? {
                pedido: lookPedido.current ?? undefined,
                ocasiao: lookOcasiao.current ?? undefined,
              }
            : undefined,
        },
        accessToken,
      );

      if (!isMounted.current) {
        return;
      }

      const avisos =
        resposta.tipo === 'LOOK' || resposta.tipo === 'SEM_LOOK'
          ? resposta.avisos
          : [];
      // A pergunta fica por último: o back reconhece a resposta ("sim") pelo
      // fim da mensagem anterior da Zyra.
      const partes =
        resposta.tipo === 'LOOK'
          ? [resposta.mensagem, resposta.clima, ...avisos, resposta.pergunta]
          : [resposta.mensagem, ...avisos];
      replaceLoadingMessage(
        loadingId,
        partes.filter((parte): parte is string => !!parte).join('\n\n'),
      );

      if (resposta.tipo === 'SALVO') {
        lookJaSalvo.current = true;
        if (resposta.jaEstavaSalvo) {
          Keyboard.dismiss();
          setDialogoSalvar({ tipo: 'jaSalvo', saindo: false });
        }
      }

      if (resposta.tipo === 'CONVERSA' && resposta.recusouSalvar) {
        salvarRecusado.current = true;
      }

      if (resposta.tipo === 'LOOK') {
        lookJaSalvo.current = false;
        salvarRecusado.current = false;

        lookPedido.current = [
          ...messages
            .filter((message) => message.author === 'user')
            .map((message) => message.text),
          normalizedText,
        ]
          .slice(-MENSAGENS_DO_PEDIDO)
          .join('\n')
          .slice(-500);
        lookOcasiao.current = resposta.ocasiao ?? null;

        recentPecaIds.current = [
          ...recentPecaIds.current,
          ...resposta.pecas.map((peca) => peca.id),
        ].slice(-PECAS_RECENTES);
        setLookPecas(resposta.pecas);
        showLookWithCollapsedChat();
        return;
      }
    } catch (error) {
      console.error('[Chat] Falha ao sugerir look:', error);

      if (isMounted.current) {
        replaceLoadingMessage(
          loadingId,
          error instanceof ApiError ? error.message : ERRO_PADRAO,
        );
      }
    }

    enviandoRef.current = false;
    if (isMounted.current) {
      setIsGenerating(false);
    }
  }

  function handleChangeText(texto: string) {
    // Com a mensagem enviada e o campo bloqueado, ninguém digita: a mudança é
    // o iOS confirmando a autocorreção da mensagem que acabou de sair.
    if (enviandoRef.current) {
      inputRef.current?.clear();
      return;
    }
    setInputText(texto);
  }

  // Sem um Touchable em volta da tela para fechar o teclado: ele virava o
  // responsável por todo toque, e no iOS a lista de mensagens não rola
  // enquanto um elemento acima dela é o responsável. Tocar na conversa já
  // fecha o teclado (keyboardShouldPersistTaps="handled"); na área do look,
  // o onTouchStart faz o mesmo sem disputar o toque.
  return (
    <View style={styles.screen}>
      {isLookReady ? (
        <Animated.View
          style={[styles.lookResultLayer, { opacity: resultOpacity }]}
          onTouchStart={Keyboard.dismiss}
        >
          <View style={styles.lookHeader}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Voltar para a tela inicial"
              activeOpacity={0.82}
              // Bolinha de 36 px; com a folga, o toque continua com 44 px.
              hitSlop={4}
              style={styles.backButton}
              onPress={handleVoltar}
            >
              {/* Desenhada aqui, com a caixa da seta centrada no viewBox: o
                    SVG baixado tinha margens irregulares e ficava torto. */}
              <Svg width={18} height={18} viewBox="0 0 24 24">
                <Path
                  d="M15.5 5l-7 7 7 7"
                  stroke={theme.colors.white}
                  strokeWidth={2.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </Svg>
            </TouchableOpacity>

            <Text style={styles.lookHeaderTitle} accessibilityRole="header">
              Seu look
            </Text>
          </View>

          {/* Peças sem fundo viram colagem, como no mockup; com alguma foto
              com fundo, os cards de antes. */}
          {cabeNaColagem(lookPecas) ? (
            <View
              style={styles.lookColagem}
              accessibilityLabel="Peças do look sugerido"
            >
              <LookColagem
                pecas={lookPecas}
                largura={areaDoLook.largura}
                altura={areaDoLook.altura}
                onPressPeca={setPecaAberta}
              />
            </View>
          ) : (
            <ScrollView
              style={styles.lookScroll}
              contentContainerStyle={styles.lookGrid}
              accessibilityLabel="Peças do look sugerido"
            >
              {lookPecas.map((peca) => (
                <ClosetItemCard
                  key={peca.id}
                  peca={peca}
                  style={[lookCardSize, styles.lookCard]}
                  onPress={() => setPecaAberta(peca)}
                />
              ))}
            </ScrollView>
          )}
        </Animated.View>
      ) : null}

      <Animated.View
        style={[
          styles.chatPanel,
          {
            height: expandedPanelHeight,
            transform: [{ translateY: panelTranslateY }],
          },
        ]}
        {...panelBodyPanResponder.panHandlers}
      >
        <View
          accessible
          accessibilityRole="button"
          accessibilityLabel={
            isLookReady
              ? 'Abrir ou recolher a conversa'
              : 'Fechar conversa e voltar para a tela inicial'
          }
          accessibilityHint="Toque ou arraste para baixo"
          style={styles.dragHandle}
          {...panelPanResponder.panHandlers}
        >
          <View style={styles.dragIndicator} />
        </View>

        <Animated.View
          style={[
            styles.messagesContainer,
            // Recolhido, só o topo do painel aparece: a lista cabe entre a
            // barra de arraste e o campo de texto.
            !isPanelExpanded && {
              flex: 0,
              height:
                COLLAPSED_PANEL_HEIGHT -
                DRAG_HANDLE_HEIGHT -
                inputHeight -
                INPUT_BOTTOM_GAP,
            },
            { opacity: conversationOpacity },
          ]}
        >
          <ScrollView
            ref={messagesScrollRef}
            contentContainerStyle={[
              styles.messagesContent,
              {
                // A caixa de texto sobe de 30 px do fundo para o teclado +
                // 16; a diferença entra aqui para nada ficar escondido.
                paddingBottom: isPanelExpanded
                  ? inputHeight +
                    INPUT_BOTTOM_GAP +
                    20 +
                    Math.max(keyboardHeight - 14, 0)
                  : 8,
              },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={16}
            onScroll={(event) => {
              messagesScrollY.current = event.nativeEvent.contentOffset.y;
            }}
            scrollEnabled={isConversationScrollable}
            bounces={false}
            onLayout={(event) => {
              messagesViewportHeight.current = event.nativeEvent.layout.height;
              atualizarRolagemDaConversa();
            }}
            onContentSizeChange={(_, altura) => {
              messagesContentHeight.current = altura;
              messagesScrollRef.current?.scrollToEnd({ animated: true });
              atualizarRolagemDaConversa();
            }}
          >
            {messages.map((message) =>
              message.author === 'zyra' ? (
                <View key={message.id} style={styles.zyraMessageRow}>
                  {/* Oval do ZYRA: a borda branca do degradê destaca o avatar
                      no painel escuro (o vinho sozinho, ~1,9:1, quase sumia). */}
                  <View
                    style={styles.zyraAvatar}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                  >
                    {/* Proporção do SVG (146 × 190). */}
                    <ZyraAvatar width={31} height={40} />
                  </View>

                  <Text style={styles.zyraMessageText}>{message.text}</Text>
                </View>
              ) : (
                <View key={message.id} style={styles.userMessage}>
                  <Text style={styles.userMessageText}>{message.text}</Text>
                </View>
              ),
            )}
          </ScrollView>
        </Animated.View>
      </Animated.View>

      <Animated.View
        style={[
          styles.chatContainer,
          { bottom: inputBottom, left: inputInset, right: inputInset },
        ]}
        onLayout={(event) => setInputHeight(event.nativeEvent.layout.height)}
      >
        <View pointerEvents="none" style={styles.chatInputGlow} />

        <View style={styles.chatInput}>
          <TextInput
            ref={inputRef}
            accessibilityLabel="Mensagem para o ZYRA"
            placeholder="Fale com o ZYRA..."
            placeholderTextColor={theme.colors.titleZyra}
            style={styles.textInput}
            value={inputText}
            onChangeText={handleChangeText}
            multiline
            // Enter envia; o texto longo quebra a linha sozinho.
            submitBehavior="submit"
            returnKeyType="send"
            onSubmitEditing={handleSend}
            onFocus={() => {
              if (isLookReadyRef.current && !expandedState.current) {
                openChatPanel();
              }
            }}
            editable={!isGenerating}
            maxLength={250}
          />

          {inputText.trim().length > 0 && !isGenerating ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Enviar mensagem"
              activeOpacity={0.8}
              style={styles.sendButton}
              onPress={handleSend}
            >
              <LinearGradient
                colors={['#DE0051', '#AB003E', '#78002C']}
                locations={[0.3, 0.67, 1]}
                start={{ x: 1, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={styles.sendButtonGradient}
              >
                <Svg width={18} height={18} viewBox="0 0 24 24">
                  <Path
                    d="M12 19V5M5 12l7-7 7 7"
                    stroke="#FFFFFF"
                    strokeWidth={2.6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                </Svg>
              </LinearGradient>
            </TouchableOpacity>
          ) : null}
        </View>
      </Animated.View>

      <PecaExpandida peca={pecaAberta} onClose={() => setPecaAberta(null)} />

      {/* Só aparece durante um envio, nunca junto com o popup de salvar. */}
      <ZyraPopup
        visible={Boolean(avisoLocalizacao)}
        variant="info"
        title={
          avisoLocalizacao ? AVISO_LOCALIZACAO[avisoLocalizacao].titulo : ''
        }
        message={
          avisoLocalizacao ? AVISO_LOCALIZACAO[avisoLocalizacao].mensagem : ''
        }
        buttonText={
          avisoLocalizacao ? AVISO_LOCALIZACAO[avisoLocalizacao].botao : ''
        }
        onConfirm={() =>
          void tentarLocalizacaoDeNovo(avisoLocalizacao !== 'SEM_SINAL')
        }
        secondaryButtonText="Continuar sem"
        onSecondaryPress={() => responderAvisoLocalizacao(null)}
        secondaryVariant="botao"
        onClose={() => responderAvisoLocalizacao(null)}
      />

      {/* Um popup só, que troca de conteúdo: no iOS, um Modal abrindo
            enquanto outro fecha às vezes não aparece. */}
      <ZyraPopup
        visible={Boolean(dialogoSalvar)}
        variant={dialogoSalvar?.tipo === 'erro' ? 'error' : 'info'}
        title={
          dialogoSalvar?.tipo === 'erro'
            ? 'Não foi possível salvar'
            : dialogoSalvar?.tipo === 'jaSalvo'
              ? TITULO_JA_SALVO
              : 'Salvar este look?'
        }
        message={
          dialogoSalvar?.tipo === 'erro'
            ? dialogoSalvar.mensagem
            : dialogoSalvar?.tipo === 'jaSalvo'
              ? MENSAGEM_JA_SALVO
              : 'Deseja guardar este look na sua Galeria de Looks?'
        }
        buttonText={
          isSalvando
            ? 'Salvando...'
            : dialogoSalvar?.tipo === 'erro'
              ? dialogoSalvar.podeTentarDeNovo
                ? 'Tentar de novo'
                : 'Voltar para o início'
              : dialogoSalvar?.tipo === 'jaSalvo'
                ? 'Ok'
                : 'Sim'
        }
        confirmDisabled={isSalvando}
        onConfirm={
          dialogoSalvar?.tipo === 'jaSalvo'
            ? handleFecharJaSalvo
            : dialogoSalvar?.tipo === 'erro' && !dialogoSalvar.podeTentarDeNovo
              ? handleNaoSalvar
              : handleSalvarLook
        }
        secondaryButtonText={
          dialogoSalvar?.tipo === 'erro'
            ? dialogoSalvar.podeTentarDeNovo
              ? 'Sair sem salvar'
              : undefined
            : dialogoSalvar?.tipo === 'jaSalvo'
              ? undefined
              : 'Não'
        }
        onSecondaryPress={handleNaoSalvar}
        secondaryVariant="botao"
        // Tocar fora do popup fecha, para quem abriu sem querer; igual ao
        // voltar do Android: fica no look, sem
        // decidir. No aviso de "já salvo", vale como o Ok.
        closeOnBackdropPress
        onClose={() => {
          if (dialogoSalvar?.tipo === 'jaSalvo') {
            handleFecharJaSalvo();
            return;
          }
          if (!isSalvando) setDialogoSalvar(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  // Começa abaixo do cabeçalho da Home (ZYRA e ícones) e cobre o resto da tela:
  // a tela do chat é transparente, e sem isso o painel do armário da Home
  // aparecia por trás do chat recolhido.
  lookResultLayer: {
    position: 'absolute',
    top: HEADER_HEIGHT,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
    paddingTop: LOOK_AREA_TOP - HEADER_HEIGHT,
    paddingHorizontal: LOOK_AREA_SIDE,
    paddingBottom: COLLAPSED_PANEL_HEIGHT + 10,
  },
  // Barra do look: voltar e título lado a lado, numa faixa própria entre o
  // logo da Home e as fotos.
  lookHeader: {
    position: 'absolute',
    top: LOOK_HEADER_TOP,
    left: LOOK_AREA_SIDE + 4,
    right: LOOK_AREA_SIDE + 4,
    height: BACK_BUTTON_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    zIndex: 3,
  },
  // Vinho sobre o fundo claro, com seta branca: contraste alto (a anterior,
  // branca sobre creme, quase sumia).
  backButton: {
    width: BACK_BUTTON_SIZE,
    height: BACK_BUTTON_SIZE,
    borderRadius: BACK_BUTTON_SIZE / 2,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 5,
    elevation: 4,
  },
  lookHeaderTitle: {
    color: theme.colors.title,
    fontFamily: theme.fonts.bold,
    fontSize: 20,
  },
  lookScroll: {
    width: '100%',
  },
  // Sobre o fundo claro do chat, um véu escuro leve no lugar do claro do
  // armário: sem ele, as peças brancas sem fundo sumiriam.
  lookCard: {
    backgroundColor: 'rgba(0,0,0,0.05)',
  },
  lookColagem: {
    alignItems: 'center',
  },
  lookGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: LOOK_GRID_GAP,
  },
  chatPanel: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 0,
    zIndex: 10,
    elevation: 10,
    backgroundColor: '#2C2C2C',
    borderTopLeftRadius: 50,
    borderTopRightRadius: 50,
    paddingHorizontal: 26,
    overflow: 'hidden',
  },
  // Área de arraste: a faixa inteira do topo do painel, não só a linha branca.
  dragHandle: {
    height: DRAG_HANDLE_HEIGHT,
    marginHorizontal: -26,
    alignItems: 'center',
    justifyContent: 'flex-start',
    // Mesma altura da barra do armário na Home, para ela não "pular" na troca.
    paddingTop: 10,
  },
  dragIndicator: {
    width: 120,
    height: 4,
    borderRadius: 999,
    backgroundColor: theme.colors.white,
  },
  messagesContainer: {
    flex: 1,
  },
  messagesContent: {
    gap: 24,
  },
  zyraMessageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  zyraAvatar: {
    width: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zyraMessageText: {
    // Sem flex, o texto longo passava da borda do painel em vez de quebrar a linha.
    flex: 1,
    color: theme.colors.white,
    fontFamily: theme.fonts.semiBold,
    fontSize: 14,
    lineHeight: 20,
  },
  userMessage: {
    alignSelf: 'flex-end',
    maxWidth: '82%',
    backgroundColor: theme.colors.white,
    borderRadius: 18,
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  userMessageText: {
    color: theme.colors.text,
    fontFamily: theme.fonts.semiBold,
    fontSize: 14,
    lineHeight: 18,
  },
  chatContainer: {
    position: 'absolute',
    zIndex: 20,
    elevation: 20,
  },
  chatInputGlow: {
    position: 'absolute',
    top: -3,
    bottom: -3,
    left: -3,
    right: -3,
    borderRadius: 24,
    backgroundColor: '#DE0051',
    shadowColor: '#DE0051',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 12,
    elevation: 12,
  },
  chatInput: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: theme.colors.white,
    paddingLeft: 18,
    paddingRight: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'flex-end',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 8,
  },
  // Cresce com o texto até ~5 linhas; depois rola por dentro.
  textInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 112,
    paddingTop: 10,
    paddingBottom: 10,
    color: theme.colors.titleZyra,
    fontFamily: theme.fonts.semiBold,
    fontSize: 14,
  },
  sendButton: {
    width: 36,
    height: 36,
    marginBottom: 2,
    borderRadius: 18,
    shadowColor: '#AB003E',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 3,
  },
  sendButtonGradient: {
    flex: 1,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
