import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  HelpCircle,
  MessageCircle,
  MessageSquare,
  Package,
  Share2,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCheck,
  Wallet,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AppFooter } from "@/components/AppFooter";
import { AppHeader } from "@/components/AppHeader";
import { AnimatedCounter, Reveal, useInViewOnce } from "@/components/landing/LandingEffects";
import { LandingHeroMockup } from "@/components/landing/LandingHeroMockup";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { whatsappLink } from "@/lib/format";
import { useSubdomain } from "@/lib/subdomain";
import { cn } from "@/lib/utils";
import { StoreView } from "./loja.$slug";

const EXAMPLE_STORE_URL = "https://www.vendas164.com.br/loja/loja-exemplo-1-64";
const PLATFORM_WHATSAPP_NUMBER = "5548936185115";
const PLATFORM_WHATSAPP_MESSAGE = "Fala! Quero saber mais sobre o Vendas 1:64 para minha loja.";

const COLLECTOR_BRANDS = [
  "Mini GT",
  "Kaido House",
  "Pop Race",
  "Inno64",
  "Tarmac Works",
  "Hot Wheels Premium",
  "Kyosho",
  "BBR",
];

const HOW_IT_WORKS_STEPS = [
  {
    number: "01",
    icon: Package,
    title: "Cadastra o lançamento",
    description: "Foto, preço e unidades, na pré-venda ou pronta entrega.",
  },
  {
    number: "02",
    icon: Share2,
    title: "Compartilha o link no grupo",
    description: "O colecionador reserva pelo link, sem você anotar nada.",
  },
  {
    number: "03",
    icon: Wallet,
    title: "Recebe do seu jeito",
    description: "Com ou sem sinal, no prazo que você definir; não pagou, a vaga libera pra fila.",
  },
];

const PLATFORM_FEATURES = [
  {
    icon: Package,
    title: "Unidades & Estoque",
    text: "Defina o limite exato de unidades disponíveis em cada modelo 1:64, na pré-venda ou na pronta entrega. Evite overselling e mantenha o controle de peças restantes em tempo real.",
  },
  {
    icon: Clock,
    title: "Prazo definido por você",
    text: "Você define o prazo de pagamento — do sinal, do saldo ou do valor total na chegada. Se o comprador não pagar até a data que você estipulou, a vaga é liberada automaticamente.",
  },
  {
    icon: Wallet,
    title: "Gestão Financeira & Saldo a Receber",
    text: "Acompanhe faturamento projetado, o que já entrou e quanto falta receber, na pré-venda e na pronta entrega.",
  },
  {
    icon: MessageSquare,
    title: "Mensagens & Cobrança no WhatsApp",
    text: "Envie lembretes de prazo e avisos de chegada da miniatura com mensagens formatadas contendo dados do pedido e chave PIX.",
  },
  {
    icon: Share2,
    title: "Links de Convite & Catálogo",
    text: "Compartilhe o link direto da sua loja ou de um produto específico em grupos e redes sociais. Os colecionadores são vinculados diretamente a você.",
  },
  {
    icon: ShieldCheck,
    title: "Painel Exclusivo do Colecionador",
    text: "Seu cliente consulta o status dos modelos encomendados, prazos de pagamento, fotos da miniatura e copia o código PIX sem complicação.",
  },
];

const FAQ_ITEMS = [
  {
    q: "Como funciona o Vendas 1:64?",
    a: "O lojista cadastra o lançamento ou o item de pronta entrega com foto, preço e unidades disponíveis e compartilha o link com seus colecionadores. O cliente escolhe a quantidade e reserva pelo link. O pagamento segue a regra do lojista: sinal no PIX, valor total ou pagamento na chegada, sempre no prazo que o lojista definir.",
  },
  {
    q: "Preciso pagar para usar a plataforma?",
    a: "Para colecionadores, a plataforma é 100% gratuita. Para lojistas, oferecemos 14 dias de teste grátis sem cartão. Os planos são baseados na quantidade de clientes: até 100 clientes (R$ 150/mês), de 100 a 300 clientes (R$ 210/mês) e de 300 a 700 clientes (R$ 280/mês).",
  },
  {
    q: "Preciso cobrar sinal para usar?",
    a: "Não. Você mantém sua forma de trabalho: com sinal, sem sinal ou 100% na chegada. Quando há pagamento via PIX, é copia e cola direto para você, sem intermediários.",
  },
  {
    q: "O que acontece se o colecionador não pagar no prazo?",
    a: "Se o comprador não pagar até a data limite que o lojista definiu, o sistema libera a vaga automaticamente para outro colecionador.",
  },
  {
    q: "Quais marcas de miniaturas posso cadastrar?",
    a: "Qualquer marca! Mini GT, Kaido House, Hot Wheels, Inno64, Tarmac Works, Majorette, POPRACE, BM Creations, Era Car e muito mais.",
  },
];

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Vendas 1:64 — Pré-vendas e Pronta Entrega de Miniaturas" },
      {
        name: "description",
        content:
          "Gerencie pré-vendas e pronta entrega, estoque e pagamentos de miniaturas colecionáveis, do jeito que você já trabalha. Lojistas vendem, colecionadores acompanham cada reserva.",
      },
      { property: "og:type", content: "website" },
      { property: "og:title", content: "Vendas 1:64 — Pré-venda e pronta entrega de miniaturas" },
      {
        property: "og:description",
        content: "Pré-venda e pronta entrega, controle de reservas e financeiro para lojas de carros em miniatura.",
      },
      { property: "og:image", content: "https://vendas164.com.br/og-image.jpg" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Vendas 1:64 — Pré-venda e pronta entrega de miniaturas" },
      {
        name: "twitter:description",
        content: "Pré-venda e pronta entrega, controle de reservas e financeiro para lojas de carros em miniatura.",
      },
      { name: "twitter:image", content: "https://vendas164.com.br/og-image.jpg" },
    ],
    links: [{ rel: "canonical", href: "https://vendas164.com.br/" }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebSite",
          "name": "Vendas 1:64",
          "url": "https://vendas164.com.br/",
        }),
      },
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Organization",
          "name": "Vendas 1:64",
          "url": "https://vendas164.com.br/",
          "logo": "https://vendas164.com.br/og-image.jpg",
          "sameAs": ["https://www.instagram.com/vendas164.com.br"],
        }),
      },
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebPage",
          "name": "Vendas 1:64 — Pré-vendas e Pronta Entrega de Miniaturas",
          "url": "https://vendas164.com.br/",
          "datePublished": "2025-01-15T00:00:00-03:00",
          "dateModified": "2026-08-30T00:00:00-03:00",
        }),
      },
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          "itemListElement": [
            {
              "@type": "ListItem",
              "position": 1,
              "name": "Início",
              "item": "https://vendas164.com.br/",
            },
          ],
        }),
      },
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          "mainEntity": [
            {
              "@type": "Question",
              "name": "Como funciona o Vendas 1:64?",
              "acceptedAnswer": {
                "@type": "Answer",
                "text": "O lojista cadastra o lançamento ou o item de pronta entrega com foto, preço e unidades disponíveis e compartilha o link com seus colecionadores. O cliente escolhe a quantidade e reserva pelo link. O pagamento segue a regra do lojista: sinal no PIX, valor total ou pagamento na chegada, sempre no prazo que o lojista definir.",
              },
            },
            {
              "@type": "Question",
              "name": "Preciso pagar para usar a plataforma?",
              "acceptedAnswer": {
                "@type": "Answer",
                "text": "Para colecionadores, a plataforma é totalmente gratuita. Para lojistas, oferecemos 14 dias de teste grátis sem cartão de crédito, e planos por faixa de clientes a partir de R$ 150/mês.",
              },
            },
            {
              "@type": "Question",
              "name": "Preciso cobrar sinal para usar?",
              "acceptedAnswer": {
                "@type": "Answer",
                "text": "Não. Você mantém sua forma de trabalho: com sinal, sem sinal ou 100% na chegada. Quando há pagamento via PIX, é copia e cola direto para você, sem intermediários.",
              },
            },
            {
              "@type": "Question",
              "name": "O que acontece se o colecionador não pagar no prazo?",
              "acceptedAnswer": {
                "@type": "Answer",
                "text": "Se o comprador não pagar até a data limite que o lojista definiu, o sistema libera a vaga automaticamente para outro colecionador.",
              },
            },
          ],
        }),
      },
    ],
  }),
  component: Home,
});

function Home() {
  const { subdomain } = useSubdomain();
  const { ref: stepsRef, inView: stepsInView } = useInViewOnce<HTMLDivElement>({
    threshold: 0.2,
    rootMargin: "0px 0px -40px 0px",
  });
  const plansRef = useRef<HTMLElement | null>(null);
  const finalCtaRef = useRef<HTMLElement | null>(null);
  const [hideMobileCta, setHideMobileCta] = useState(false);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const targets = [plansRef.current, finalCtaRef.current].filter(Boolean) as HTMLElement[];
    if (targets.length === 0) return;

    const visibleMap = new Map<Element, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          visibleMap.set(entry.target, entry.isIntersecting);
        }
        setHideMobileCta(Array.from(visibleMap.values()).some(Boolean));
      },
      { threshold: 0.12 },
    );

    for (const target of targets) {
      observer.observe(target);
    }
    return () => observer.disconnect();
  }, []);

  if (subdomain) {
    return <StoreView slug={subdomain} />;
  }

  const commercialWhatsAppDigits = PLATFORM_WHATSAPP_NUMBER.trim();
  const whatsAppCommercialUrl = commercialWhatsAppDigits
    ? whatsappLink(commercialWhatsAppDigits, PLATFORM_WHATSAPP_MESSAGE)
    : "";

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-background text-foreground overflow-x-clip pb-24 md:pb-0">
        <AppHeader />

        <main className="flex-1">
          {/* Hero Section */}
          <section className="landing-hero-bg border-b border-border/40 relative overflow-hidden">
            <div aria-hidden="true" className="landing-dot-grid pointer-events-none absolute inset-0" />

            <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-10 sm:py-14 md:grid-cols-2 md:items-center md:py-20">
              <div className="space-y-6">
                <Badge
                  variant="outline"
                  className="border-primary/35 text-primary bg-primary/10 px-3 py-1 text-xs font-semibold gap-1.5 inline-flex items-center"
                >
                  <Sparkles className="size-3.5" /> Plataforma Especializada em Miniaturas 1:64
                </Badge>

                <h1 className="text-4xl font-extrabold leading-[1.08] sm:text-5xl tracking-tight">
                  Pré-venda e pronta entrega de miniaturas,{" "}
                  <span className="bg-gradient-to-r from-primary via-amber-400 to-orange-500 bg-clip-text text-transparent">
                    sem planilha.
                  </span>
                </h1>

                <p className="max-w-lg text-base md:text-lg text-muted-foreground leading-relaxed">
                  Cadastre as unidades, receba do jeito que você já trabalha — com ou sem sinal no PIX —, defina o prazo de pagamento e notifique seus colecionadores em 1 clique. Não pagou no seu prazo, a vaga libera.
                </p>

                <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3 pt-1">
                  <Button asChild size="lg" className="landing-cta-glow font-bold gap-2 w-full sm:w-auto">
                    <Link to="/vendedor" search={{ tab: "produtos" }}>
                      Testar 14 dias grátis <ArrowRight className="size-4" />
                    </Link>
                  </Button>
                  <Button asChild size="lg" variant="secondary" className="font-semibold gap-2 w-full sm:w-auto">
                    <a href={EXAMPLE_STORE_URL} target="_blank" rel="noopener noreferrer">
                      Ver loja de exemplo <ExternalLink className="size-4" />
                    </a>
                  </Button>
                </div>

                <ul className="pt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/30 text-xs sm:text-sm text-foreground/85">
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="size-4 text-primary shrink-0" />
                    <span>14 dias grátis</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="size-4 text-primary shrink-0" />
                    <span>Sem cartão</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="size-4 text-primary shrink-0" />
                    <span>Sem mudar sua forma de trabalho</span>
                  </li>
                </ul>

                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <UserCheck className="size-3.5 text-primary shrink-0" />
                  <span>Já é colecionador?</span>
                  <Link
                    to="/painel"
                    className="font-semibold text-foreground underline underline-offset-4 decoration-primary/50 hover:text-primary transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Acompanhar minhas reservas
                  </Link>
                </div>
              </div>

              <div className="relative">
                <LandingHeroMockup />
              </div>
            </div>
          </section>

          {/* Faixa de marcas */}
          <section className="border-b border-border/30 bg-card/30 py-6 overflow-hidden">
            <div className="mx-auto max-w-6xl px-4 mb-3 text-center">
              <p className="text-xs font-medium tracking-wide text-muted-foreground">
                Feito para quem vende os lançamentos que o grupo disputa
              </p>
            </div>
            <div className="relative mx-auto max-w-6xl overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]">
              <div className="animate-marquee-slow flex items-center gap-8 sm:gap-12 py-1">
                {COLLECTOR_BRANDS.map((brand) => (
                  <span
                    key={brand}
                    className="shrink-0 font-display text-sm sm:text-base font-semibold tracking-wider uppercase text-muted-foreground/75 transition-colors hover:text-foreground"
                  >
                    {brand}
                  </span>
                ))}
                {COLLECTOR_BRANDS.map((brand) => (
                  <span
                    key={`${brand}-dup`}
                    aria-hidden="true"
                    className="shrink-0 font-display text-sm sm:text-base font-semibold tracking-wider uppercase text-muted-foreground/75"
                  >
                    {brand}
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* Como funciona (3 passos com linha de progresso animada) */}
          <section id="como-funciona" className="mx-auto max-w-6xl px-4 py-16">
            <Reveal className="text-center max-w-2xl mx-auto mb-12">
              <Badge variant="outline" className="border-primary/30 text-primary bg-primary/5 mb-3">
                Como funciona
              </Badge>
              <h2 className="text-3xl font-bold tracking-tight md:text-4xl">
                Do grupo do WhatsApp para o pedido organizado em 3 passos
              </h2>
            </Reveal>

            <div ref={stepsRef} className="relative">
              {/* Linha de progresso horizontal no desktop */}
              <div
                aria-hidden="true"
                className="hidden md:block absolute top-11 left-[16%] right-[16%] h-0.5 bg-border/50 overflow-hidden rounded-full"
              >
                <div
                  className={cn(
                    "h-full w-full origin-left bg-gradient-to-r from-primary via-amber-400 to-emerald-500 transition-transform duration-1000 ease-out",
                    stepsInView ? "scale-x-100" : "scale-x-0",
                  )}
                />
              </div>

              {/* Linha de progresso vertical no mobile */}
              <div
                aria-hidden="true"
                className="md:hidden absolute left-7 top-10 bottom-10 w-0.5 bg-border/50 overflow-hidden rounded-full"
              >
                <div
                  className={cn(
                    "h-full w-full origin-top bg-gradient-to-b from-primary via-amber-400 to-emerald-500 transition-transform duration-1000 ease-out",
                    stepsInView ? "scale-y-100" : "scale-y-0",
                  )}
                />
              </div>

              <div className="grid gap-6 md:grid-cols-3">
                {HOW_IT_WORKS_STEPS.map((step, index) => (
                  <Reveal key={step.number} delayMs={index * 120}>
                    <div className="relative flex md:block items-start gap-4 rounded-2xl border border-border/50 bg-card/70 p-6 transition-all duration-300 hover:border-primary/40 hover:-translate-y-1 h-full overflow-hidden">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none select-none font-display text-6xl font-black text-foreground/[0.05] absolute right-4 top-2 leading-none"
                      >
                        {step.number}
                      </span>

                      <div className="relative z-10 flex size-12 shrink-0 items-center justify-center rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/25 via-primary/10 to-amber-500/10 text-primary shadow-sm md:mx-auto md:mb-5">
                        <step.icon className="size-5" />
                      </div>

                      <div className="relative z-10 md:text-center space-y-1.5">
                        <p className="text-xs font-bold uppercase tracking-wider text-primary">
                          Passo {step.number}
                        </p>
                        <h3 className="text-lg font-bold tracking-tight">{step.title}</h3>
                        <p className="text-sm text-muted-foreground leading-relaxed">
                          {step.description}
                        </p>
                      </div>
                    </div>
                  </Reveal>
                ))}
              </div>
            </div>
          </section>

          {/* Destaques / Funcionalidades da Plataforma */}
          <section id="recursos" className="mx-auto max-w-6xl px-4 py-16 border-t border-border/30">
            <Reveal className="text-center max-w-2xl mx-auto mb-12">
              <Badge variant="outline" className="border-border text-muted-foreground mb-3">
                Recursos Principais
              </Badge>
              <h2 className="text-3xl font-bold tracking-tight md:text-4xl">
                Tudo o que você precisa para gerenciar pré-vendas e pronta entrega
              </h2>
              <p className="mt-3 text-muted-foreground">
                Elimine planilhas manuais, evite o descontrole de reservas e mantenha seus colecionadores sempre informados.
              </p>
            </Reveal>

            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {PLATFORM_FEATURES.map((item, index) => (
                <Reveal key={item.title} delayMs={index * 80} className="h-full">
                  <Card className="h-full border-border/50 bg-card/45 hover:bg-card/85 hover:-translate-y-1 hover:border-primary/50 hover:shadow-lg hover:shadow-primary/5 transition-all duration-300 group">
                    <CardContent className="p-6">
                      <div className="size-11 rounded-xl bg-gradient-to-br from-primary/20 via-primary/10 to-amber-500/10 border border-primary/20 flex items-center justify-center text-primary group-hover:from-primary/30 group-hover:to-amber-500/20 group-hover:scale-105 transition-all duration-300">
                        <item.icon className="size-5 shrink-0" />
                      </div>
                      <h3 className="mt-4 text-lg font-semibold tracking-tight">{item.title}</h3>
                      <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{item.text}</p>
                    </CardContent>
                  </Card>
                </Reveal>
              ))}
            </div>
          </section>

          {/* Ancoragem de ROI: Como a plataforma se paga sozinha */}
          <section id="roi" className="border-t border-border/30 bg-gradient-to-b from-card/30 to-primary/5 py-16">
            <div className="mx-auto max-w-5xl px-4 space-y-10">
              <Reveal className="text-center max-w-2xl mx-auto space-y-3">
                <Badge variant="outline" className="border-emerald-500/40 text-emerald-500 bg-emerald-500/10">
                  <TrendingUp className="size-3.5 mr-1" /> Retorno Garantido (ROI)
                </Badge>
                <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight">
                  Por que o Vendas 1:64 se paga no primeiro lote?
                </h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Não veja o software como custo. Veja como uma ferramenta que estanca o prejuízo de miniaturas encalhadas por desistência.
                </p>
              </Reveal>

              {/* Contadores animados de impacto */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-2xl border border-border/50 bg-card/60 p-4 text-center">
                  <p className="font-display text-2xl sm:text-3xl font-black text-primary">
                    <AnimatedCounter to={300} prefix="R$ " suffix="+" />
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    em miniaturas paradas evitadas por lote
                  </p>
                </div>
                <div className="rounded-2xl border border-border/50 bg-card/60 p-4 text-center">
                  <p className="font-display text-2xl sm:text-3xl font-black text-emerald-500">
                    <AnimatedCounter to={1} suffix=" desistência" />
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    evitada já paga a mensalidade da loja
                  </p>
                </div>
                <div className="rounded-2xl border border-border/50 bg-card/60 p-4 text-center">
                  <p className="font-display text-2xl sm:text-3xl font-black text-foreground">
                    <AnimatedCounter to={14} suffix=" dias" />
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    grátis para testar sem cartão de crédito
                  </p>
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-6">
                {/* O método antigo */}
                <Reveal className="h-full">
                  <div className="h-full rounded-3xl border border-destructive/25 bg-destructive/[0.04] p-6 sm:p-8 space-y-4">
                    <div className="flex items-center gap-2.5 text-destructive font-bold text-lg">
                      <XCircle className="size-6 shrink-0" />
                      <span>Sem o Vendas 1:64 (WhatsApp & Caderno)</span>
                    </div>
                    <ul className="space-y-3 text-xs sm:text-sm text-muted-foreground">
                      <li className="flex items-start gap-2">
                        <span className="text-destructive font-bold">✕</span>
                        <span>Colecionador pede para reservar 2 Mini GT no WhatsApp e depois simplesmente não responde mais.</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="text-destructive font-bold">✕</span>
                        <span>Você fica com <strong>R$ 300+ de miniaturas paradas</strong> no estoque e capital travado.</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="text-destructive font-bold">✕</span>
                        <span>Horas gastas cobrando um por um e conferindo comprovantes bancários perdidos na galeria.</span>
                      </li>
                    </ul>
                  </div>
                </Reveal>

                {/* Com o Vendas 1:64 */}
                <Reveal delayMs={100} className="h-full">
                  <div className="h-full rounded-3xl border border-emerald-500/45 bg-emerald-500/[0.06] p-6 sm:p-8 space-y-4 shadow-[0_0_40px_-16px_rgba(16,185,129,0.35)]">
                    <div className="flex items-center gap-2.5 text-emerald-500 font-bold text-lg">
                      <CheckCircle2 className="size-6 shrink-0" />
                      <span>Com o Vendas 1:64 (Automatizado)</span>
                    </div>
                    <ul className="space-y-3 text-xs sm:text-sm text-foreground">
                      {[
                        <>
                          <strong>Pagamento do seu jeito:</strong> com sinal no PIX, valor total ou 100% na chegada — a plataforma se adapta à sua regra, não o contrário.
                        </>,
                        <>
                          <strong>Vaga liberada no seu prazo:</strong> não pagou até a data que você definiu, o próximo da fila assume.
                        </>,
                        <>
                          <strong>1 única desistência evitada já paga a mensalidade</strong> da plataforma!
                        </>,
                      ].map((bullet, idx) => (
                        <Reveal key={idx} delayMs={idx * 120}>
                          <li className="flex items-start gap-2">
                            <Check className="size-4 text-emerald-500 shrink-0 mt-0.5" />
                            <span>{bullet}</span>
                          </li>
                        </Reveal>
                      ))}
                    </ul>
                  </div>
                </Reveal>
              </div>
            </div>
          </section>

          {/* Tabela de Planos e Preços */}
          <section id="planos" ref={plansRef} className="border-t border-border/30 py-16">
            <div className="mx-auto max-w-6xl px-4">
              <Reveal className="text-center max-w-2xl mx-auto mb-12 space-y-2">
                <Badge variant="outline" className="border-primary/30 text-primary mb-2">
                  Planos por Quantidade de Clientes
                </Badge>
                <h2 className="text-3xl font-bold tracking-tight md:text-4xl">
                  Planos transparentes que acompanham o seu crescimento
                </h2>
                <p className="mt-2 text-muted-foreground text-sm">
                  Escolha a faixa de colecionadores da sua loja. Todos os planos incluem <strong>14 dias de teste grátis</strong> sem necessidade de cartão de crédito.
                </p>
              </Reveal>

              <div className="grid md:grid-cols-3 gap-6 items-stretch">
                {/* Plano 1: Até 100 clientes */}
                <div className="rounded-3xl border border-border/60 bg-card/60 p-7 space-y-6 flex flex-col justify-between hover:border-primary/40 hover:-translate-y-1.5 transition-all duration-300">
                  <div className="space-y-4">
                    <Badge variant="outline" className="text-xs border-muted-foreground/40">
                      Iniciante
                    </Badge>
                    <div>
                      <h3 className="text-xl font-bold">Até 100 Clientes</h3>
                      <p className="text-xs text-muted-foreground mt-0.5">Para lojistas iniciando ou vendedores individuais</p>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-black text-foreground">R$ 150</span>
                      <span className="text-xs text-muted-foreground">/ mês</span>
                    </div>

                    <ul className="space-y-2.5 text-xs text-muted-foreground pt-2">
                      {[
                        "Até 100 colecionadores vinculados",
                        "Pré-vendas, pronta entrega e lançamentos ILIMITADOS",
                        "Controle de pagamento via PIX, com ou sem sinal",
                        "Prazo de pagamento definido por você, com liberação automática da vaga",
                        "Mensagens prontas para WhatsApp",
                        "14 dias de teste grátis inclusos",
                      ].map((item, i) => (
                        <li key={i} className="flex items-center gap-2">
                          <Check className="size-4 text-primary shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Button asChild variant="outline" size="lg" className="w-full font-semibold">
                    <Link to="/vendedor" search={{ tab: "produtos" }}>
                      Testar Grátis (Até 100)
                    </Link>
                  </Button>
                </div>

                {/* Plano 2: De 100 até 300 clientes (DESTAQUE) */}
                <div className="relative md:-my-3 md:scale-[1.03] z-10 rounded-3xl border-2 border-primary bg-gradient-to-b from-primary/15 via-card to-card p-7 space-y-6 flex flex-col justify-between glow hover:-translate-y-1.5 transition-all duration-300">
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
                    <Badge className="bg-primary text-primary-foreground px-3.5 py-1 font-bold text-xs shadow-md whitespace-nowrap">
                      Mais escolhido
                    </Badge>
                  </div>

                  <div className="space-y-4 pt-2">
                    <Badge variant="outline" className="text-xs border-primary/40 text-primary bg-primary/10">
                      Crescimento
                    </Badge>
                    <div>
                      <h3 className="text-xl font-bold">100 até 300 Clientes</h3>
                      <p className="text-xs text-muted-foreground mt-0.5">Para lojas com fluxo frequente de remessas e pré-vendas</p>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-black text-primary">R$ 210</span>
                      <span className="text-xs text-muted-foreground">/ mês</span>
                    </div>

                    <ul className="space-y-2.5 text-xs text-foreground pt-2">
                      {[
                        "De 100 até 300 clientes vinculados",
                        "Lançamentos e pedidos ILIMITADOS",
                        "Controle financeiro de lucros e custos",
                        "Personalização de logotipo, cores e banner",
                        "Recuperação automática de vagas por falta de pagamento no prazo",
                        "Suporte prioritário via WhatsApp",
                      ].map((item, i) => (
                        <li key={i} className="flex items-center gap-2 font-medium">
                          <Check className="size-4 text-primary shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Button asChild size="lg" className="glow font-bold w-full bg-primary text-primary-foreground">
                    <Link to="/vendedor" search={{ tab: "produtos" }}>
                      Criar Loja (100 a 300)
                    </Link>
                  </Button>
                </div>

                {/* Plano 3: De 300 a 700 clientes */}
                <div className="rounded-3xl border border-border/60 bg-card/60 p-7 space-y-6 flex flex-col justify-between hover:border-primary/40 hover:-translate-y-1.5 transition-all duration-300">
                  <div className="space-y-4">
                    <Badge variant="outline" className="text-xs border-muted-foreground/40">
                      Escala Pro
                    </Badge>
                    <div>
                      <h3 className="text-xl font-bold">300 até 700 Clientes</h3>
                      <p className="text-xs text-muted-foreground mt-0.5">Para grandes estoques, importadores e distribuidores</p>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-black text-foreground">R$ 280</span>
                      <span className="text-xs text-muted-foreground">/ mês</span>
                    </div>

                    <ul className="space-y-2.5 text-xs text-muted-foreground pt-2">
                      {[
                        "De 300 até 700 clientes cadastrados",
                        "Alto volume de reservas simultâneas",
                        "Relatórios completos de giro e faturamento",
                        "Links e vitrines personalizadas para grupos",
                        "Gestão avançada de clientes e histórico",
                        "Atendimento e suporte VIP",
                      ].map((item, i) => (
                        <li key={i} className="flex items-center gap-2">
                          <Check className="size-4 text-primary shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Button asChild variant="outline" size="lg" className="w-full font-semibold">
                    <Link to="/vendedor" search={{ tab: "produtos" }}>
                      Escolher Plano (300 a 700)
                    </Link>
                  </Button>
                </div>
              </div>

              <p className="mt-8 text-center text-xs sm:text-sm text-muted-foreground">
                Sem taxa de instalação · Cancele quando quiser · Suporte no WhatsApp
              </p>
            </div>
          </section>

          {/* FAQ Section */}
          <section id="faq" className="border-t border-border/30 py-16">
            <div className="mx-auto max-w-3xl px-4">
              <Reveal className="text-center max-w-2xl mx-auto mb-10">
                <Badge variant="outline" className="border-border text-muted-foreground mb-3">
                  <HelpCircle className="size-3 mr-1" /> Perguntas Frequentes
                </Badge>
                <h2 className="text-3xl font-bold tracking-tight md:text-4xl">
                  Dúvidas sobre a plataforma?
                </h2>
                <p className="mt-3 text-muted-foreground text-sm">
                  Respostas rápidas para as perguntas mais comuns de lojistas e colecionadores.
                </p>
              </Reveal>

              <Accordion type="single" collapsible className="space-y-3">
                {FAQ_ITEMS.map((faq, index) => (
                  <AccordionItem
                    key={faq.q}
                    value={`faq-${index}`}
                    className="rounded-2xl border border-border/50 bg-card/60 px-5 transition-colors data-[state=open]:border-primary/40"
                  >
                    <AccordionTrigger className="py-4 text-sm font-semibold text-foreground hover:no-underline hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg">
                      {faq.q}
                    </AccordionTrigger>
                    <AccordionContent className="text-sm text-muted-foreground leading-relaxed border-t border-border/20 pt-3 pb-4">
                      {faq.a}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </div>
          </section>

          {/* CTA Final */}
          <section
            id="cta-final"
            ref={finalCtaRef}
            className="border-t border-border/30 bg-gradient-to-br from-primary/15 via-card/80 to-amber-500/10 py-16 text-center"
          >
            <Reveal className="mx-auto max-w-4xl px-4 space-y-6">
              <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight">
                Pronto para profissionalizar suas pré-vendas e pronta entrega?
              </h2>
              <p className="text-muted-foreground max-w-xl mx-auto text-sm sm:text-base">
                Cadastre seus lançamentos em menos de 2 minutos e comece seu período de 14 dias gratuitos sem cartão.
              </p>
              <div className="flex flex-col sm:flex-row flex-wrap justify-center gap-3 pt-2">
                <Button asChild size="lg" className="glow font-bold gap-2">
                  <Link to="/vendedor" search={{ tab: "produtos" }}>
                    Testar 14 dias grátis <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="font-semibold gap-2 bg-background/60">
                  <a href={EXAMPLE_STORE_URL} target="_blank" rel="noopener noreferrer">
                    Ver loja de exemplo <ExternalLink className="size-4" />
                  </a>
                </Button>
              </div>
            </Reveal>
          </section>
        </main>

        {/* Botão flutuante de WhatsApp (ativado ao definir PLATFORM_WHATSAPP_NUMBER) */}
        {whatsAppCommercialUrl && (
          <a
            href={whatsAppCommercialUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Falar no WhatsApp sobre o Vendas 1:64"
            className={cn(
              "fixed right-4 z-40 inline-flex items-center gap-2 rounded-full bg-emerald-600 px-3.5 py-3 text-xs sm:text-sm font-bold text-white shadow-lg shadow-emerald-950/40 transition-all duration-300 hover:bg-emerald-500 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:bottom-6",
              hideMobileCta ? "bottom-4" : "bottom-20",
            )}
          >
            <MessageCircle className="size-5 shrink-0" />
            <span className="hidden sm:inline">Falar no WhatsApp</span>
          </a>
        )}

        {/* CTA fixo no rodapé (apenas mobile, some quando planos/CTA final entram na tela) */}
        <div
          aria-hidden={hideMobileCta}
          className={cn(
            "md:hidden fixed inset-x-0 bottom-0 z-40 border-t border-border/60 bg-background/95 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] transition-all duration-300",
            hideMobileCta ? "translate-y-full opacity-0 pointer-events-none" : "translate-y-0 opacity-100",
          )}
        >
          <Button asChild size="lg" className="glow w-full font-bold gap-2">
            <Link to="/vendedor" search={{ tab: "produtos" }} tabIndex={hideMobileCta ? -1 : undefined}>
              Testar 14 dias grátis <ArrowRight className="size-4" />
            </Link>
          </Button>
        </div>

        <AppFooter />
      </div>
    </ErrorBoundary>
  );
}
