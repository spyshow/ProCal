'use client';

import Link from "next/link";
import { motion, type Variants } from "framer-motion";
import {
  Zap,
  Cable,
  CircuitBoard,
  GitBranch,
  FileText,
  Building2,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  CheckCircle2,
  Cpu,
  Calculator,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { IsometricBuilding } from "@/components/IsometricBuilding";
import { NyyCablePathway } from "@/components/NyyCablePathway";
import { PricingCablePathway } from "@/components/PricingCablePathway";
import { HeroSlideshow } from "@/components/HeroSlideshow";
import { SimpleElectricPanel } from "@/components/SimpleElectricPanel";
import { PricingSection } from "@/components/PricingSection";
import { useTranslation } from "@/i18n";
import { LanguageSelector } from "@/components/LanguageSelector";
import { ThemeSelector } from "@/components/ThemeSelector";
import { ProCalLogo } from "@/components/brand/ProCalLogo";

const heroContainerVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.12,
      delayChildren: 0.05,
    },
  },
};

const heroItemVariants: Variants = {
  hidden: { opacity: 0, y: 20 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.5,
      ease: "easeOut",
    },
  },
};

const cardContainerVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.08,
    },
  },
};

const cardItemVariants: Variants = {
  hidden: { opacity: 0, y: 16 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.4,
      ease: "easeOut",
    },
  },
};

export default function Home() {
  const { t, isRtl } = useTranslation();

  return (
    <div className="relative min-h-screen bg-[var(--background-color,#030712)] text-[var(--foreground-color,#f8fafc)] overflow-hidden bg-grid-pattern selection:bg-orange-500 selection:text-white transition-colors duration-200">
      {/* Background Radial Glow Beams */}
      <div className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 w-[800px] h-[500px] bg-orange-600/10 dark:bg-orange-600/15 blur-[120px] rounded-full" />
      <div className="pointer-events-none absolute right-10 top-1/3 w-[400px] h-[400px] bg-amber-500/10 blur-[100px] rounded-full" />
      <div className="pointer-events-none absolute left-10 bottom-10 w-[500px] h-[400px] bg-orange-500/5 dark:bg-slate-800/20 blur-[100px] rounded-full" />

      {/* NYY-F 4-Core Armored Power Cable Pathway (Spans behind Hero & Explore sections into PG-48 Gland) */}
      <NyyCablePathway />

      {/* NYY-J 4-Core Power Feeder Pathway (Spans from bottom PG-36 Gland of Panel into Pricing Module Inlet) */}
      <PricingCablePathway />

      {/* Top Header / Navigation Bar */}
      <header className="sticky top-0 z-50 border-b border-[var(--border-color,rgba(255,255,255,0.1))] bg-[var(--card-bg,#030712)]/85 backdrop-blur-xl transition-colors duration-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2">
          {/* Logo Mark */}
          <Link href="/dashboard" prefetch={false} className="flex items-center gap-2 sm:gap-3 group shrink-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-orange-600/15 border border-orange-500/30 flex items-center justify-center shadow-[0_0_15px_rgba(234,88,12,0.2)] group-hover:scale-105 transition-transform">
              <ProCalLogo size={22} />
            </div>
            <div>
              <span className="text-lg sm:text-xl font-bold tracking-tight text-[var(--foreground-color,#fff)] flex items-center gap-1.5">
                {t('common.appName', 'ProCal')}
                <span className="text-[10px] sm:text-xs font-semibold px-1.5 sm:px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-600 dark:text-orange-400 border border-orange-500/30">
                  PRO
                </span>
              </span>
              <p className="hidden sm:flex text-[10.5px] text-[var(--table-header-color,#94a3b8)] tracking-tight font-medium items-center gap-1 whitespace-nowrap">
                <span>Low Voltage Electrical Design,</span>
                <span className="text-orange-500 dark:text-orange-400 font-bold">Solved</span>
              </p>
            </div>
          </Link>

          {/* Action Navigation & Top Language/Theme Switcher */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <Link
              href="/tools"
              prefetch={false}
              className="text-xs font-semibold text-[var(--table-header-color,#94a3b8)] hover:text-orange-500 transition-colors hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg hover:bg-[var(--card-bg-subtle,#111827)] border border-transparent hover:border-[var(--border-color,#1f2937)]"
            >
              <Zap className="w-3.5 h-3.5 text-orange-500" />
              <span>Free Tools</span>
            </Link>
            <a
              href="#pricing"
              className="text-xs font-semibold text-[var(--table-header-color,#94a3b8)] hover:text-orange-500 transition-colors hidden md:inline-flex items-center gap-1 px-3 py-1.5 rounded-lg hover:bg-[var(--card-bg-subtle,#111827)] border border-transparent hover:border-[var(--border-color,#1f2937)]"
            >
              <span>{t('nav.pricing', 'Pricing')}</span>
              <span className="px-1.5 py-0.2 rounded bg-orange-500/20 text-orange-600 dark:text-orange-400 text-[10px] font-mono">$49 / Project</span>
            </a>
            <ThemeSelector variant="dropdown" />
            <LanguageSelector variant="dropdown" />
            <Link href="/login" prefetch={false} className="hidden sm:inline-flex">
              <Button variant="ghost" size="sm">
                {t('auth.signInBtn', 'Sign In')}
              </Button>
            </Link>
            <Link href="/dashboard" prefetch={false} className="hidden sm:inline-flex">
              <Button variant="glow" size="sm" className="gap-2">
                <span>{t('dashboard.title', 'Launch App')}</span>
                {isRtl ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
              </Button>
            </Link>
          </div>
        </div>

        {/* Mobile Quick Navigation Bar (< 640px) */}
        <div className="flex sm:hidden items-center justify-between gap-2 px-3 py-2 border-t border-[var(--border-color,rgba(255,255,255,0.08))] bg-[var(--card-bg,#030712)]/95 text-xs">
          <div className="flex items-center gap-3">
            <Link href="/tools" prefetch={false} className="font-semibold text-[var(--table-header-color,#94a3b8)] hover:text-orange-500 flex items-center gap-1">
              <Zap className="w-3 h-3 text-orange-500" />
              <span>Free Tools</span>
            </Link>
            <a href="#pricing" className="font-semibold text-[var(--table-header-color,#94a3b8)] hover:text-orange-500">
              {t('nav.pricing', 'Pricing')}
            </a>
            <Link href="/login" prefetch={false} className="font-semibold text-[var(--table-header-color,#94a3b8)] hover:text-orange-500">
              {t('auth.signInBtn', 'Sign In')}
            </Link>
          </div>
          <Link href="/dashboard" prefetch={false}>
            <Button variant="glow" size="sm" className="h-7 px-2.5 text-[11px] gap-1">
              <span>{t('nav.dashboard', 'Dashboard')}</span>
              {isRtl ? <ArrowLeft className="w-3 h-3" /> : <ArrowRight className="w-3 h-3" />}
            </Button>
          </Link>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative z-10 pt-20 pb-16 md:pt-32 md:pb-28 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center overflow-visible">
        {/* Cable Origin Anchor Point (Under the Building Foundation / Substation Base) */}
        <div id="building-cable-origin" className="absolute right-[20%] sm:right-[26%] top-[480px] sm:top-[530px] w-4 h-4 pointer-events-none opacity-0 z-0" />

        {/* Isometric 3D Architectural Building in Hero Background */}
        <IsometricBuilding />

        <motion.div
          className="relative z-20"
          variants={heroContainerVariants}
          initial="hidden"
          animate="visible"
        >
          <motion.div variants={heroItemVariants} className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-orange-500/10 border border-orange-500/30 text-orange-600 dark:text-orange-300 text-xs font-medium mb-8 shadow-[0_0_15px_rgba(234,88,12,0.15)]">
            <Sparkles className="w-3.5 h-3.5 text-orange-500 dark:text-orange-400" />
            <span>Low Voltage Electrical Design, <span className="text-orange-500 dark:text-orange-400 font-bold">Solved</span> &mdash; {t('landing.heroBadge', 'Next-Generation Load Calculation & Electrical Design System')}</span>
          </motion.div>

          <motion.h1
            variants={heroItemVariants}
            className="text-4xl sm:text-6xl md:text-7xl font-extrabold tracking-tight text-[var(--foreground-color,#fff)] max-w-5xl mx-auto leading-[1.1]"
          >
            {t('landing.heroTitlePrefix', 'Precision Electrical Engineering')}{" "}
            <span
              className="bg-gradient-to-r from-orange-500 via-amber-500 to-orange-600 dark:from-orange-400 dark:via-amber-300 dark:to-orange-500 bg-clip-text text-transparent"
              style={{ WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}
            >
              {t('landing.heroTitleSuffix', 'Automated & Simplified')}
            </span>
          </motion.h1>

          <motion.p
            variants={heroItemVariants}
            className="mt-6 text-lg sm:text-xl text-[var(--foreground-color)]/80 max-w-3xl mx-auto font-normal leading-relaxed"
          >
            {t('landing.heroDesc', 'Streamline building load calculations, cable schedule sizing, breaker coordination, single-line diagrams (SLD), and professional printable PDF reports for industrial projects.')}
          </motion.p>

          {/* Hero CTAs */}
          <motion.div
            variants={heroItemVariants}
            className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4"
          >
            <Link href="/dashboard" prefetch={false} className="w-full sm:w-auto">
              <Button variant="glow" size="lg" className="w-full sm:w-auto gap-2 px-8 py-6 text-base">
                <span>{t('landing.launchApp', 'Open Engineering Dashboard')}</span>
                {isRtl ? <ArrowLeft className="w-5 h-5" /> : <ArrowRight className="w-5 h-5" />}
              </Button>
            </Link>
            <Link href="/tools" prefetch={false} className="w-full sm:w-auto">
              <Button variant="outline" size="lg" className="w-full sm:w-auto gap-2 px-8 py-6 text-base">
                <Calculator className="w-5 h-5 text-orange-400" />
                <span>{t('landing.tryFreeTools', 'Try our Free Tools')}</span>
              </Button>
            </Link>
          </motion.div>

          {/* Feature Pill Highlights */}
          <motion.div
            variants={heroItemVariants}
            className="mt-12 flex flex-wrap items-center justify-center gap-3 text-xs sm:text-sm text-[var(--table-header-color,#64748b)]"
          >
            <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--card-bg,#0b0f19)]/90 border border-[var(--border-color,#1f2937)] shadow-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400" /> {t('landing.standards', 'IEC & NEC Standard Calculations')}
            </span>
            <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--card-bg,#0b0f19)]/90 border border-[var(--border-color,#1f2937)] shadow-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400" /> {t('landing.smartSwitchgear', 'Smart Switchgear & Protection Catalog')}
            </span>
            <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--card-bg,#0b0f19)]/90 border border-[var(--border-color,#1f2937)] shadow-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400" /> {t('landing.automatedRiser', 'Automated Riser & SLD Generation')}
            </span>
            <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--card-bg,#0b0f19)]/90 border border-[var(--border-color,#1f2937)] shadow-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400" /> {t('landing.printablePdf', 'Printable PDF Schedules')}
            </span>
          </motion.div>
        </motion.div>
      </section>

      {/* Explore ProCal in Action Section (NYY Cable flows under this section) */}
      <HeroSlideshow />

      {/* Electric Panel Enclosure with PG Gland wrapping Precision Electrical Engineering */}
      <section className="relative py-12 md:py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 z-20">
        <SimpleElectricPanel>
          {/* Section Header inside the Electric Panel */}
          <div className="text-center mb-12">
            <Badge variant="glow" className="mb-3">
              {t('common.appName', 'ProCal')} PRO
            </Badge>
            <h2 className="text-3xl sm:text-4xl font-bold text-[var(--foreground-color,#fff)] tracking-tight">
              {t('landing.heroTitlePrefix', 'Precision Electrical Engineering')}
            </h2>
            <p className="text-[var(--table-header-color,#94a3b8)] mt-2 max-w-2xl mx-auto text-sm sm:text-base">
              {t('landing.heroDesc', 'Everything you need from preliminary load sizing to final switchboard single-line diagram output.')}
            </p>
          </div>

          {/* Feature Grid Cards inside the Electric Panel with Motion */}
          <motion.div
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
            variants={cardContainerVariants}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, margin: "-50px" }}
          >
            <motion.div variants={cardItemVariants} whileHover={{ y: -4, transition: { duration: 0.2 } }}>
              <Card className="glow-card border-[var(--border-color,#1f2937)] bg-[var(--card-bg,#0b0f19)] h-full flex flex-col justify-between shadow-lg">
                <CardHeader>
                  <div className="w-12 h-12 rounded-lg bg-orange-600/15 border border-orange-500/30 flex items-center justify-center text-orange-400 mb-2">
                    <Zap className="w-6 h-6" />
                  </div>
                  <CardTitle>{t('landing.loadTitle', 'Building Load Calculator')}</CardTitle>
                  <CardDescription>
                    {t('landing.loadDesc', 'Calculate connected, demand, and diversified power requirements across complex multi-building and multi-floor structures.')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <Link href="/calculator" prefetch={false} className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-500 dark:text-orange-400 hover:text-orange-600 dark:hover:text-orange-300">
                    <span>{t('dashboard.openCalculator', 'Launch Calculator')}</span>
                    {isRtl ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                  </Link>
                </CardContent>
              </Card>
            </motion.div>

            <motion.div variants={cardItemVariants} whileHover={{ y: -4, transition: { duration: 0.2 } }}>
              <Card className="glow-card border-[var(--border-color,#1f2937)] bg-[var(--card-bg,#0b0f19)] h-full flex flex-col justify-between shadow-lg">
                <CardHeader>
                  <div className="w-12 h-12 rounded-lg bg-amber-600/15 border border-amber-500/30 flex items-center justify-center text-amber-400 mb-2">
                    <Cable className="w-6 h-6" />
                  </div>
                  <CardTitle>{t('landing.cableTitle', 'Cable Sizing & Voltage Drop')}</CardTitle>
                  <CardDescription>
                    {t('landing.cableDesc', 'Automate conductor sizing, insulation selection, parallel runs, and voltage drop validation for distribution cables.')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <Link href="/cable-schedule" prefetch={false} className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-500 dark:text-amber-400 hover:text-amber-600 dark:hover:text-amber-300">
                    <span>{t('nav.cableSchedule', 'Open Cable Schedule')}</span>
                    {isRtl ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                  </Link>
                </CardContent>
              </Card>
            </motion.div>

            <motion.div variants={cardItemVariants} whileHover={{ y: -4, transition: { duration: 0.2 } }}>
              <Card className="glow-card border-[var(--border-color,#1f2937)] bg-[var(--card-bg,#0b0f19)] h-full flex flex-col justify-between shadow-lg">
                <CardHeader>
                  <div className="w-12 h-12 rounded-lg bg-emerald-600/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mb-2">
                    <CircuitBoard className="w-6 h-6" />
                  </div>
                  <CardTitle>{t('landing.breakersTitle', 'Breaker & Protection Selection')}</CardTitle>
                  <CardDescription>
                    {t('landing.breakersDesc', 'Match MCCBs, MCBs, and ACB protection devices with exact trip ratings, breaking capacities, and frame sizes.')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <Link href="/breaker-schedule" prefetch={false} className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-500 dark:text-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-300">
                    <span>{t('nav.breakerSchedule', 'View Breakers')}</span>
                    {isRtl ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                  </Link>
                </CardContent>
              </Card>
            </motion.div>

            <motion.div variants={cardItemVariants} whileHover={{ y: -4, transition: { duration: 0.2 } }}>
              <Card className="glow-card border-[var(--border-color,#1f2937)] bg-[var(--card-bg,#0b0f19)] h-full flex flex-col justify-between shadow-lg">
                <CardHeader>
                  <div className="w-12 h-12 rounded-lg bg-sky-600/15 border border-sky-500/30 flex items-center justify-center text-sky-400 mb-2">
                    <Cpu className="w-6 h-6" />
                  </div>
                  <CardTitle>{t('landing.panelTitle', 'Panel & Switchboard Designer')}</CardTitle>
                  <CardDescription>
                    {t('landing.panelDesc', 'Design distribution board layouts, busbar ratings, phase balancing (R-Y-B), and spare circuit allocations.')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <Link href="/panel" prefetch={false} className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-500 dark:text-sky-400 hover:text-sky-600 dark:hover:text-sky-300">
                    <span>{t('landing.configurePanels', 'Configure Panels')}</span>
                    {isRtl ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                  </Link>
                </CardContent>
              </Card>
            </motion.div>

            <motion.div variants={cardItemVariants} whileHover={{ y: -4, transition: { duration: 0.2 } }}>
              <Card className="glow-card border-[var(--border-color,#1f2937)] bg-[var(--card-bg,#0b0f19)] h-full flex flex-col justify-between shadow-lg">
                <CardHeader>
                  <div className="w-12 h-12 rounded-lg bg-indigo-600/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 mb-2">
                    <GitBranch className="w-6 h-6" />
                  </div>
                  <CardTitle>{t('landing.sldTitle', 'Interactive SLD & Riser Diagrams')}</CardTitle>
                  <CardDescription>
                    {t('landing.sldDesc', 'Generate dynamic single line diagrams and vertical building riser trees automatically linked to project data.')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <Link href="/sld" prefetch={false} className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-500 dark:text-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300">
                    <span>{t('landing.openSld', 'Open SLD Designer')}</span>
                    {isRtl ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                  </Link>
                </CardContent>
              </Card>
            </motion.div>

            <motion.div variants={cardItemVariants} whileHover={{ y: -4, transition: { duration: 0.2 } }}>
              <Card className="glow-card border-[var(--border-color,#1f2937)] bg-[var(--card-bg,#0b0f19)] h-full flex flex-col justify-between shadow-lg">
                <CardHeader>
                  <div className="w-12 h-12 rounded-lg bg-rose-600/15 border border-rose-500/30 flex items-center justify-center text-rose-400 mb-2">
                    <FileText className="w-6 h-6" />
                  </div>
                  <CardTitle>{t('landing.reportsTitle', 'Printable Executive PDF Reports')}</CardTitle>
                  <CardDescription>
                    {t('landing.reportsDesc', 'Export high-resolution cover sheets, bill of materials (BOM), schedule tables, and SLD views ready for submission.')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <Link href="/reports" prefetch={false} className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-500 dark:text-rose-400 hover:text-rose-600 dark:hover:text-rose-300">
                    <span>{t('landing.generateReports', 'Generate Reports')}</span>
                    {isRtl ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                  </Link>
                </CardContent>
              </Card>
            </motion.div>
          </motion.div>
        </SimpleElectricPanel>
      </section>

      {/* Pricing Section (NYY Feeder Cable from Electric Panel enters here via PG-36 Gland) */}
      <PricingSection />

      {/* Footer */}
      <footer className="border-t border-[var(--border-color,#1f2937)] bg-[var(--card-bg,#030712)] py-10 transition-colors duration-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[var(--table-header-color,#64748b)]">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded bg-orange-600/20 border border-orange-500/40 flex items-center justify-center">
              <ProCalLogo size={14} />
            </div>
            <span>{t('common.appName', 'ProCal')} &copy; {new Date().getFullYear()} &mdash; Low Voltage Electrical Design, <span className="text-orange-500 dark:text-orange-400 font-medium">Solved</span></span>
          </div>

          <div className="flex flex-wrap items-center gap-4 sm:gap-6">
            <ThemeSelector variant="footer" />
            <LanguageSelector variant="footer" />
            <Link href="/tools" prefetch={false} className="hover:text-[var(--foreground-color,#fff)] transition-colors">
              Free Tools
            </Link>
            <a href="#pricing" className="hover:text-[var(--foreground-color,#fff)] transition-colors">
              {t('nav.pricing', 'Pricing')}
            </a>
            <Link href="/dashboard" prefetch={false} className="hover:text-[var(--foreground-color,#fff)] transition-colors">
              {t('nav.dashboard', 'Dashboard')}
            </Link>
            <Link href="/projects" prefetch={false} className="hover:text-[var(--foreground-color,#fff)] transition-colors">
              {t('nav.projects', 'Projects')}
            </Link>
            <Link href="/settings" prefetch={false} className="hover:text-[var(--foreground-color,#fff)] transition-colors">
              {t('nav.settings', 'Settings')}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
