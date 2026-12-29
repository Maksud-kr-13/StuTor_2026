import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { AppIcon, Card, StuTorScreen, useStuTorPalette } from "@/components/stutor-ui";
import { Article, ArticleCategory, ArticleReaderContent, articleFeedCacheKey, articleImageProxyUrl, articleReaderFailureMessage, fetchArticleReaderContent, fetchArticles, formatArticleAge, getCachedArticleFeed, readArticleBookmarks, readArticleInterests, readCachedArticleFeed, readSavedArticles, translateArticleText, warmArticleFeed, writeArticleBookmarks, writeArticleInterests, writeSavedArticles } from "@/lib/article-corner";
import { articleHasFullReaderText, articleWithReaderContent, cleanTranslatedArticleTitle, savedArticleTextStatus, splitArticleTranslationParagraphs } from "@/lib/article-corner-utils";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { listenToFirebaseAuth } from "@/lib/firebase-client";

const CATEGORIES: { id: ArticleCategory; label: string; icon: React.ComponentProps<typeof AppIcon>["name"] }[] = [
  { id: "all", label: "For you", icon: "auto-awesome" },
  { id: "education", label: "Education", icon: "school" },
  { id: "technology", label: "Tech", icon: "devices" },
  { id: "science", label: "Science", icon: "science" },
  { id: "world", label: "World", icon: "public" },
  { id: "business", label: "Business", icon: "business" },
  { id: "health", label: "Health", icon: "health-and-safety" },
  { id: "culture", label: "Culture", icon: "palette" },
  { id: "entertainment", label: "Entertainment", icon: "movie" },
  { id: "movie", label: "Movie", icon: "movie" },
  { id: "sports", label: "Sports", icon: "sports-soccer" },
];

export default function ArticlesScreen() {
  const palette = useStuTorPalette();
  const insets = useSafeAreaInsets();
  const [category, setCategory] = useState<ArticleCategory>("all");
  const [query, setQuery] = useState("");
  const initialFeedKey = articleFeedCacheKey({ category: "all", query: "", interests: [], limit: 30 });
  const [articles, setArticles] = useState<Article[]>(() => getCachedArticleFeed({ category: "all", query: "", interests: [], limit: 30 })?.articles || []);
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [savedArticles, setSavedArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedRefreshing, setFeedRefreshing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [showSaved, setShowSaved] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | undefined>(() => getCachedArticleFeed({ category: "all", query: "", interests: [], limit: 30 })?.cachedAt);
  const [interests, setInterests] = useState<ArticleCategory[]>([]);
  const [interestsOpen, setInterestsOpen] = useState(false);
  const [reader, setReader] = useState<Article | null>(null);
  const [readerContent, setReaderContent] = useState<ArticleReaderContent | null>(null);
  const [readerLoading, setReaderLoading] = useState(false);
  const [readerError, setReaderError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");
  const requestId = useRef(0);
  const readerRequestId = useRef(0);
  const articlesRef = useRef<Article[]>(articles);
  const [loadedFeedKey, setLoadedFeedKey] = useState(initialFeedKey);
  const bookmarkIdsRef = useRef<string[]>([]);
  const savedArticlesRef = useRef<Article[]>([]);
  const pendingSaveIdsRef = useRef(new Set<string>());
  const articleOwnerUidRef = useRef<string | null>(null);

  const persistSavedArticles = useCallback(async (next: Article[]) => {
    await writeSavedArticles(next);
    savedArticlesRef.current = next;
    setSavedArticles(next);
  }, []);

  const commitSavedState = useCallback(async (nextBookmarks: string[], nextArticles: Article[]) => {
    const previousBookmarks = bookmarkIdsRef.current;
    const previousArticles = savedArticlesRef.current;
    bookmarkIdsRef.current = nextBookmarks;
    savedArticlesRef.current = nextArticles;
    setBookmarks(nextBookmarks);
    setSavedArticles(nextArticles);
    try {
      await writeSavedArticles(nextArticles);
      await writeArticleBookmarks(nextBookmarks);
    } catch (cause) {
      bookmarkIdsRef.current = previousBookmarks;
      savedArticlesRef.current = previousArticles;
      setBookmarks(previousBookmarks);
      setSavedArticles(previousArticles);
      await Promise.allSettled([writeSavedArticles(previousArticles), writeArticleBookmarks(previousBookmarks)]);
      throw cause;
    }
  }, []);

  const load = useCallback(async (refresh = false) => {
    const currentRequest = ++requestId.current;
    const options = { category, query, interests: category === "all" ? interests : undefined, limit: 30 };
    const currentFeedKey = articleFeedCacheKey(options);
    const applyFeed = (result: { articles: Article[]; cachedAt?: string }) => {
      articlesRef.current = result.articles || [];
      setArticles(result.articles || []);
      setCachedAt(result.cachedAt);
      setLoadedFeedKey(currentFeedKey);
    };
    const cached = getCachedArticleFeed(options);
    let networkApplied = false;
    let feedApplied = Boolean(cached);
    if (refresh) setRefreshing(true);
    setFeedRefreshing(true);
    if (cached) {
      applyFeed(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError("");
    void (cached ? Promise.resolve(cached) : readCachedArticleFeed(options)).then((stored) => {
      if (!stored || networkApplied || currentRequest !== requestId.current) return;
      feedApplied = true;
      applyFeed(stored);
      setError("");
      setLoading(false);
    }).catch(() => undefined);
    try {
      const result = refresh || cached ? await fetchArticles(options) : await warmArticleFeed(options);
      if (!result) throw new Error("The news feed could not be loaded.");
      networkApplied = true;
      feedApplied = true;
      if (currentRequest === requestId.current) {
        applyFeed(result);
      }
    } catch (cause) {
      if (currentRequest === requestId.current && !feedApplied) setError(cause instanceof Error ? cause.message : "The news feed could not be loaded.");
    } finally {
      if (currentRequest === requestId.current) {
        setLoading(false);
        setRefreshing(false);
        setFeedRefreshing(false);
      }
    }
  }, [category, interests, query]);

  useEffect(() => listenToFirebaseAuth((user) => {
    const uid = user?.uid || null;
    if (articleOwnerUidRef.current === uid) return;
    articleOwnerUidRef.current = uid;
    requestId.current += 1;
    bookmarkIdsRef.current = [];
    savedArticlesRef.current = [];
    setBookmarks([]);
    setSavedArticles([]);
    setInterests([]);
    if (!uid) return;
    void readArticleBookmarks().then((ids) => {
      if (articleOwnerUidRef.current !== uid) return;
      bookmarkIdsRef.current = ids;
      setBookmarks(ids);
    });
    void readSavedArticles().then((items) => {
      if (articleOwnerUidRef.current !== uid) return;
      savedArticlesRef.current = items;
      setSavedArticles(items);
    });
    void readArticleInterests().then((items) => {
      if (articleOwnerUidRef.current === uid) setInterests(items);
    });
  }) || undefined, []);
  useEffect(() => {
    if (showSaved) return;
    const timer = setTimeout(() => { void load(); }, query.trim() ? 500 : 0);
    return () => clearTimeout(timer);
  }, [category, load, showSaved]);

  const rankedArticles = useMemo(() => [...articles].sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()), [articles]);
  const trendingArticles = rankedArticles.slice(0, 6);
  const trendingIds = new Set(trendingArticles.map((article) => article.id));
  const editorArticles = rankedArticles.filter((article) => !trendingIds.has(article.id) && Boolean(article.imageUrl || article.description)).slice(0, 6);
  const sectionIds = new Set([...trendingArticles, ...editorArticles].map((article) => article.id));
  const latestArticles = rankedArticles.filter((article) => !sectionIds.has(article.id));
  const requestedFeedKey = articleFeedCacheKey({ category, query, interests: category === "all" ? interests : undefined, limit: 30 });
  const visibleArticles = showSaved ? savedArticles : loadedFeedKey === requestedFeedKey ? articles : [];
  const categoryLabel = CATEGORIES.find((item) => item.id === category)?.label || "your topics";
  const carouselArticles = visibleArticles.slice(0, 5);
  const leadArticle = visibleArticles[5] || visibleArticles[0];
  const secondaryArticles = visibleArticles.slice(6);
  const storyArticles = secondaryArticles.slice(0, 4);
  const listArticles = secondaryArticles.slice(storyArticles.length);
  const [carouselIndex, setCarouselIndex] = useState(0);
  useEffect(() => { setCarouselIndex(0); }, [articles.length, category, query, showSaved]);

  const toggleBookmark = async (article: Article) => {
    const id = article.id;
    const ownerUid = articleOwnerUidRef.current;
    if (bookmarkIdsRef.current.includes(id)) {
      const next = bookmarkIdsRef.current.filter((value) => value !== id);
      try {
        await commitSavedState(next, savedArticlesRef.current.filter((item) => item.id !== id));
      } catch {
        setSaveNotice("This article could not be removed from saved stories. Please try again.");
        setTimeout(() => setSaveNotice(""), 3200);
      }
      return;
    }
    if (pendingSaveIdsRef.current.has(id)) return;
    pendingSaveIdsRef.current.add(id);
    setSaveNotice("Preparing the story for offline reading…");
    try {
      let snapshot = article;
      if (!snapshot.readerParagraphs?.length) {
        try {
          const content = await fetchArticleReaderContent(article.url);
          snapshot = articleWithReaderContent(article, content);
        } catch { /* Save the provider preview, but clearly label it as a preview. */ }
      }
      if (!ownerUid || articleOwnerUidRef.current !== ownerUid || bookmarkIdsRef.current.includes(id)) return;
      const next = [...bookmarkIdsRef.current, id];
      await commitSavedState(next, [snapshot, ...savedArticlesRef.current.filter((item) => item.id !== id)]);
      setSaveNotice(snapshot.readerParagraphs?.length ? "Full story saved for offline reading." : snapshot.description?.trim() ? "Only the provider preview could be saved; full publisher text was unavailable." : "No story text was available to save; only its headline and metadata were kept.");
      setTimeout(() => setSaveNotice(""), 3200);
    } catch {
      setSaveNotice("The story could not be saved on this device. Check available storage and try again.");
      setTimeout(() => setSaveNotice(""), 3200);
    } finally {
      pendingSaveIdsRef.current.delete(id);
    }
  };
  const openArticle = (article: Article) => {
    const currentReaderRequest = ++readerRequestId.current;
    const ownerUid = articleOwnerUidRef.current;
    const hasOfflineFullText = articleHasFullReaderText(article);
    setReaderError("");
    setReader(article);
    setReaderContent(hasOfflineFullText ? { title: article.title, sourceUrl: article.url, imageUrl: article.imageUrl, paragraphs: article.readerParagraphs!.filter((paragraph) => paragraph.trim()) } : null);
    setReaderLoading(!hasOfflineFullText);
    if (hasOfflineFullText) return;
    void fetchArticleReaderContent(article.url).then((content) => {
      const snapshot = articleWithReaderContent(article, content);
      if (ownerUid && articleOwnerUidRef.current === ownerUid && bookmarkIdsRef.current.includes(article.id)) {
        void persistSavedArticles([snapshot, ...savedArticlesRef.current.filter((item) => item.id !== article.id)]).catch(() => {
          setSaveNotice("The full story loaded, but its offline copy could not be updated on this device.");
          setTimeout(() => setSaveNotice(""), 3200);
        });
      }
      if (currentReaderRequest !== readerRequestId.current) return;
      setReaderContent(content);
    }).catch((cause) => { if (currentReaderRequest === readerRequestId.current && !article.readerParagraphs?.length) setReaderError(articleReaderFailureMessage(cause)); }).finally(() => { if (currentReaderRequest === readerRequestId.current) setReaderLoading(false); });
  };
  const toggleInterest = async (interest: ArticleCategory) => {
    const next = interests.includes(interest) ? interests.filter((item) => item !== interest) : interests.length < 5 ? [...interests, interest] : interests;
    setInterests(next);
    await writeArticleInterests(next);
    if (category === "all") void load(true);
  };

  const readerSnapshot = reader && readerContent?.paragraphs?.length ? articleWithReaderContent(reader, readerContent) : reader;

  return (
    <StuTorScreen>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : Platform.OS === "android" ? "height" : undefined} style={styles.flex}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { void load(true); }} tintColor={palette.accent} />}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        contentContainerStyle={styles.scroll}
      >
        <View style={styles.topBar}>
          <View>
            <Text style={[styles.kicker, { color: palette.accent }]}>STUTOR BRIEFING</Text>
            <Text style={[styles.title, { color: palette.text }]}>Article Corner</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showSaved ? "Show all articles" : "Show saved articles"}
            onPress={() => setShowSaved((value) => !value)}
            style={[styles.savedButton, { backgroundColor: showSaved ? palette.accent : palette.card, borderColor: showSaved ? palette.accent : palette.border }]}
          >
            <AppIcon name={showSaved ? "close" : "bookmark-border"} color={showSaved ? "#FFFFFF" : palette.accent} size={19} />
            <Text style={[styles.savedButtonText, { color: showSaved ? "#FFFFFF" : palette.accent }]}>{showSaved ? "Close" : `${bookmarks.length} saved`}</Text>
          </Pressable>
        </View>

        <View style={[styles.masthead, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
          <View style={[styles.mastheadRule, { backgroundColor: palette.accent }]} />
          <View style={styles.mastheadCopy}>
            <View style={styles.mastheadMeta}><Text style={[styles.mastheadEyebrow, { color: palette.accent }]}>THE STUTOR READER</Text><Text style={[styles.mastheadDate, { color: palette.muted }]}>DAILY EDITION</Text></View>
            <Text style={[styles.mastheadTitle, { color: palette.text }]}>{showSaved ? "Your reading list" : "News worth reading"}</Text>
            <Text style={[styles.mastheadSub, { color: palette.muted }]}>{showSaved ? "Stories saved for later." : "Ideas, discoveries, and context for curious learners."}</Text>
          </View>
          <View style={[styles.mastheadMark, { borderColor: palette.border, backgroundColor: palette.card }]}><AppIcon name="menu-book" color={palette.accent} size={24} /></View>
          <View pointerEvents="none" style={styles.printTexture}>
            {[0, 1, 2, 3, 4, 5].map((line) => <View key={line} style={[styles.textureLine, { top: 12 + line * 11, backgroundColor: palette.border }]} />)}
            <View style={[styles.textureDot, { backgroundColor: palette.accent }]} /><View style={[styles.textureDot, styles.textureDotTwo, { backgroundColor: palette.accent }]} />
          </View>
        </View>

        <View style={[styles.searchBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <AppIcon name="search" color={palette.muted} size={20} />
          <TextInput value={query} onChangeText={setQuery} onSubmitEditing={() => void load()} placeholder="Search the briefing" placeholderTextColor={palette.muted} returnKeyType="search" style={[styles.searchInput, { color: palette.text }]} />
          {query ? <Pressable onPress={() => setQuery("")} accessibilityLabel="Clear search"><AppIcon name="close" color={palette.muted} size={18} /></Pressable> : null}
        </View>

        <Pressable onPress={() => setFiltersOpen(true)} accessibilityRole="button" accessibilityLabel="Choose article topic" style={[styles.filterButton, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={[styles.filterIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="tune" size={17} color={palette.accent} /></View>
          <View style={styles.filterCopy}><Text style={[styles.filterEyebrow, { color: palette.muted }]}>BROWSE TOPICS</Text><Text style={[styles.filterLabel, { color: palette.text }]}>{showSaved ? "Saved stories" : CATEGORIES.find((item) => item.id === category)?.label || "For you"}</Text></View>
          <AppIcon name="keyboard-arrow-down" size={21} color={palette.muted} />
        </Pressable>

        {error ? <Card style={[styles.errorCard, { backgroundColor: `${palette.error}12`, borderColor: `${palette.error}45` }]}>
          <AppIcon name="error-outline" color={palette.error} size={20} />
          <Text style={[styles.errorText, { color: palette.error }]}>{error}</Text>
          <Pressable onPress={() => void load(true)}><Text style={[styles.retry, { color: palette.accent }]}>Retry</Text></Pressable>
        </Card> : null}

        {!showSaved && feedRefreshing && visibleArticles.length ? <View style={[styles.feedLoadingBar, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
          <ActivityIndicator color={palette.accent} size="small" />
          <Text style={[styles.feedLoadingText, { color: palette.muted }]}>Updating {categoryLabel} stories…</Text>
        </View> : null}

        {loading && !visibleArticles.length ? <View style={styles.loading}><ActivityIndicator color={palette.accent} /><Text style={[styles.loadingText, { color: palette.muted }]}>Curating your briefing…</Text></View> : visibleArticles.length ? <>
          <View style={styles.sectionHeading}>
            <View><Text style={[styles.sectionKicker, { color: palette.accent }]}>{showSaved ? "READ LATER" : category === "all" ? "FOR YOU" : "THE LATEST"}</Text><Text style={[styles.sectionTitle, { color: palette.text }]}>{showSaved ? "Saved for you" : category === "all" ? "Your daily briefing" : "Worth your attention"}</Text></View>
            <View style={styles.updateStamp}><AppIcon name="schedule" size={14} color={palette.muted} /><Text style={[styles.updateText, { color: palette.muted }]}>{cachedAt ? "Updated" : "Live now"}</Text></View>
          </View>
          {!showSaved && category === "all" ? <>
            <SectionHeading label="TRENDING NOW" title="What readers are opening" palette={palette} />
            {trendingArticles.length > 0 ? <View style={styles.carouselSection}>
            <View style={styles.storySectionHeader}><View><Text style={[styles.sectionKicker, { color: palette.accent }]}>FEATURED CAROUSEL</Text><Text style={[styles.carouselTitle, { color: palette.text }]}>Swipe through the briefing</Text></View><Text style={[styles.storySectionHint, { color: palette.muted }]}>{carouselIndex + 1} / {trendingArticles.length}</Text></View>
            <ScrollView
              horizontal
              pagingEnabled
              decelerationRate="fast"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.carouselRail}
              onMomentumScrollEnd={(event) => setCarouselIndex(Math.min(trendingArticles.length - 1, Math.round(event.nativeEvent.contentOffset.x / 304)))}
            >
              {trendingArticles.map((article) => <CarouselCard key={article.id} article={article} saved={bookmarks.includes(article.id)} onOpen={() => openArticle(article)} onBookmark={() => void toggleBookmark(article)} />)}
            </ScrollView>
            <View style={styles.carouselDots}>{trendingArticles.map((article, index) => <View key={article.id} style={[styles.carouselDot, { backgroundColor: index === carouselIndex ? palette.accent : palette.border }]} />)}</View>
          </View> : null}
            <SectionHeading label="EDITOR'S PICKS" title="Stories selected for depth" palette={palette} />
            <View style={styles.secondaryList}>{editorArticles.map((article, index) => <CompactArticle key={article.id} article={article} saved={bookmarks.includes(article.id)} index={index + 1} onBookmark={() => void toggleBookmark(article)} onOpen={() => openArticle(article)} />)}</View>
            <SectionHeading label="LATEST" title="Fresh from the news desk" palette={palette} />
            <View style={styles.secondaryList}>{latestArticles.map((article, index) => <CompactArticle key={article.id} article={article} saved={bookmarks.includes(article.id)} index={index + 1} onBookmark={() => void toggleBookmark(article)} onOpen={() => openArticle(article)} />)}</View>
          </> : <>
            <View style={[styles.sectionRule, { backgroundColor: palette.border }]}><View style={[styles.sectionRuleAccent, { backgroundColor: palette.accent }]} /><Text style={[styles.sectionRuleText, { color: palette.muted }]}>{"01 / EDITOR'S PICKS"}</Text></View>
            {carouselArticles.length > 1 ? <View style={styles.carouselSection}><View style={styles.storySectionHeader}><View><Text style={[styles.sectionKicker, { color: palette.accent }]}>FEATURED CAROUSEL</Text><Text style={[styles.carouselTitle, { color: palette.text }]}>Swipe through the briefing</Text></View><Text style={[styles.storySectionHint, { color: palette.muted }]}>{carouselIndex + 1} / {carouselArticles.length}</Text></View><ScrollView horizontal pagingEnabled decelerationRate="fast" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.carouselRail} onMomentumScrollEnd={(event) => setCarouselIndex(Math.min(carouselArticles.length - 1, Math.round(event.nativeEvent.contentOffset.x / 304)))}>{carouselArticles.map((article) => <CarouselCard key={article.id} article={article} saved={bookmarks.includes(article.id)} snapshotStatus={showSaved ? savedArticleTextStatus(article) : undefined} onOpen={() => openArticle(article)} onBookmark={() => void toggleBookmark(article)} />)}</ScrollView><View style={styles.carouselDots}>{carouselArticles.map((article, index) => <View key={article.id} style={[styles.carouselDot, { backgroundColor: index === carouselIndex ? palette.accent : palette.border }]} />)}</View></View> : null}
            {leadArticle ? <LeadArticle article={leadArticle} saved={bookmarks.includes(leadArticle.id)} snapshotStatus={showSaved ? savedArticleTextStatus(leadArticle) : undefined} onBookmark={() => void toggleBookmark(leadArticle)} onOpen={() => openArticle(leadArticle)} /> : null}
            {storyArticles.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storyRail}>{storyArticles.map((article) => <StoryCard key={article.id} article={article} saved={bookmarks.includes(article.id)} snapshotStatus={showSaved ? savedArticleTextStatus(article) : undefined} onBookmark={() => void toggleBookmark(article)} onOpen={() => openArticle(article)} />)}</ScrollView> : null}
            {listArticles.length ? <View style={styles.secondaryList}>{listArticles.map((article, index) => <CompactArticle key={article.id} article={article} saved={bookmarks.includes(article.id)} snapshotStatus={showSaved ? savedArticleTextStatus(article) : undefined} index={index + 1} onBookmark={() => void toggleBookmark(article)} onOpen={() => openArticle(article)} />)}</View> : null}
          </>}
        </> : <Card style={[styles.empty, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
          <View style={[styles.emptyIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name={showSaved ? "bookmark-border" : "newspaper"} color={palette.accent} size={28} /></View>
          <Text style={[styles.emptyTitle, { color: palette.text }]}>{showSaved ? "Your reading list is empty" : "No stories found"}</Text>
          <Text style={[styles.emptyBody, { color: palette.muted }]}>{showSaved ? "Tap the bookmark on a story to keep it here for later." : "Try another category or search phrase."}</Text>
        </Card>}

        <Text style={[styles.attribution, { color: palette.muted }]}>Feed cards show licensed-provider previews. Open a story to read the available content inside StuTor.</Text>
      </ScrollView>
      </KeyboardAvoidingView>
      <Modal visible={filtersOpen} transparent animationType="slide" onRequestClose={() => setFiltersOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setFiltersOpen(false)} accessibilityLabel="Close topic picker" />
          <View style={[styles.filterSheet, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}><View><Text style={[styles.sheetEyebrow, { color: palette.accent }]}>DISCOVER</Text><Text style={[styles.sheetTitle, { color: palette.text }]}>Choose a topic</Text></View><Pressable onPress={() => setFiltersOpen(false)} accessibilityLabel="Close topic picker" style={[styles.sheetClose, { backgroundColor: palette.cardAlt }]}><AppIcon name="close" size={19} color={palette.muted} /></Pressable></View>
            <Text style={[styles.sheetBody, { color: palette.muted }]}>Shape your daily briefing around what you want to read. Select up to five interests for a more focused For you feed.</Text>
            <View style={styles.topicGrid}>
              {CATEGORIES.map((item) => {
                const selected = category === item.id && !showSaved;
                return <Pressable key={item.id} onPress={() => { setShowSaved(false); setCategory(item.id); setFiltersOpen(false); }} style={[styles.topicOption, { backgroundColor: selected ? palette.text : palette.cardAlt, borderColor: selected ? palette.text : palette.border }]}><View style={[styles.topicIcon, { backgroundColor: selected ? `${palette.background}22` : palette.accentSoft }]}><AppIcon name={item.icon} size={18} color={selected ? palette.background : palette.accent} /></View><Text style={[styles.topicLabel, { color: selected ? palette.background : palette.text }]}>{item.label}</Text>{selected ? <AppIcon name="check" size={18} color={palette.background} /> : null}</Pressable>;
              })}
              <Pressable onPress={() => { setShowSaved(true); setFiltersOpen(false); }} style={[styles.topicOption, { backgroundColor: showSaved ? palette.text : palette.cardAlt, borderColor: showSaved ? palette.text : palette.border }]}><View style={[styles.topicIcon, { backgroundColor: showSaved ? `${palette.background}22` : palette.accentSoft }]}><AppIcon name="bookmark" size={18} color={showSaved ? palette.background : palette.accent} /></View><Text style={[styles.topicLabel, { color: showSaved ? palette.background : palette.text }]}>Saved</Text>{showSaved ? <AppIcon name="check" size={18} color={palette.background} /> : null}</Pressable>
            </View>
            <Pressable onPress={() => { setInterestsOpen(true); setFiltersOpen(false); }} style={[styles.interestsButton, { backgroundColor: palette.accentSoft, borderColor: palette.accent }]}><AppIcon name="auto-awesome" size={17} color={palette.accent} /><Text style={[styles.interestsButtonText, { color: palette.accent }]}>{interests.length ? `${interests.length} interests selected` : "Choose your interests"}</Text><AppIcon name="chevron-right" size={18} color={palette.accent} /></Pressable>
          </View>
        </View>
      </Modal>
      <Modal visible={interestsOpen} animationType="slide" onRequestClose={() => setInterestsOpen(false)}>
        <StuTorScreen>
          <ScrollView contentContainerStyle={styles.interestsSheet} showsVerticalScrollIndicator={false}>
            <View style={styles.readerHeader}><View><Text style={[styles.sheetEyebrow, { color: palette.accent }]}>PERSONALIZE</Text><Text style={[styles.readerTitle, { color: palette.text }]}>Your interests</Text></View><Pressable onPress={() => setInterestsOpen(false)} accessibilityLabel="Close interests" style={[styles.sheetClose, { backgroundColor: palette.cardAlt }]}><AppIcon name="close" size={19} color={palette.muted} /></Pressable></View>
            <Text style={[styles.sheetBody, { color: palette.muted }]}>Your For you feed will prioritize these topics while still keeping the briefing fresh and varied.</Text>
            <View style={styles.interestList}>{CATEGORIES.filter((item) => item.id !== "all").map((item) => { const selected = interests.includes(item.id); return <Pressable key={item.id} onPress={() => void toggleInterest(item.id)} style={[styles.interestOption, { backgroundColor: selected ? palette.text : palette.card, borderColor: selected ? palette.text : palette.border }]}><View style={[styles.topicIcon, { backgroundColor: selected ? `${palette.background}22` : palette.accentSoft }]}><AppIcon name={item.icon} size={18} color={selected ? palette.background : palette.accent} /></View><Text style={[styles.topicLabel, { color: selected ? palette.background : palette.text }]}>{item.label}</Text>{selected ? <AppIcon name="check" size={18} color={palette.background} /> : null}</Pressable>; })}</View>
            <Pressable onPress={() => setInterestsOpen(false)} style={[styles.doneButton, { backgroundColor: palette.accent }]}><Text style={styles.doneButtonText}>Done</Text></Pressable>
          </ScrollView>
        </StuTorScreen>
      </Modal>
      <Modal visible={Boolean(reader)} animationType="slide" onRequestClose={() => setReader(null)}>
          <View style={[styles.reader, { backgroundColor: palette.background }]}>
          <View style={[styles.readerToolbar, { backgroundColor: palette.card, borderBottomColor: palette.border, paddingTop: insets.top, minHeight: 62 + insets.top }]}><Pressable onPress={() => setReader(null)} accessibilityLabel="Close article reader" style={styles.readerClose}><AppIcon name="close" size={21} color={palette.text} /></Pressable><Text numberOfLines={1} style={[styles.readerToolbarTitle, { color: palette.text }]}>{reader?.title || "Article"}</Text>{reader ? <Pressable onPress={() => void toggleBookmark(readerSnapshot || reader)} accessibilityRole="button" accessibilityLabel={bookmarks.includes(reader.id) ? "Remove article from saved stories" : "Save article for offline reading"} style={[styles.readerToolbarSave, { backgroundColor: bookmarks.includes(reader.id) ? palette.accentSoft : palette.accent }]}><AppIcon name={bookmarks.includes(reader.id) ? "bookmark" : "bookmark-border"} size={17} color={bookmarks.includes(reader.id) ? palette.accent : "#FFFFFF"} /><Text style={[styles.readerToolbarSaveText, { color: bookmarks.includes(reader.id) ? palette.accent : "#FFFFFF" }]}>{bookmarks.includes(reader.id) ? "Saved" : "Save"}</Text></Pressable> : <View style={styles.readerClose} />}</View>
          {reader ? <InAppStory key={reader.id} article={readerSnapshot || reader} content={readerContent} palette={palette} loading={readerLoading} failed={readerError} saved={bookmarks.includes(reader.id)} onSave={() => void toggleBookmark(readerSnapshot || reader)} /> : null}
        </View>
      </Modal>
      {saveNotice ? <View pointerEvents="none" style={[styles.saveToast, { backgroundColor: palette.card, borderColor: palette.accent, borderWidth: 1 }]}><AppIcon name="check-circle" size={24} color={palette.accent} /><View><Text style={[styles.saveToastTitle, { color: palette.text }]}>Article saved</Text><Text style={[styles.saveToastBody, { color: palette.muted }]}>{saveNotice}</Text></View></View> : null}
    </StuTorScreen>
  );
}

function LeadArticle({ article, saved, snapshotStatus, onBookmark, onOpen }: { article: Article; saved: boolean; snapshotStatus?: string; onBookmark: () => void; onOpen: () => void }) {
  const palette = useStuTorPalette();
  return <Card style={[styles.leadCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Read ${article.title}`} style={({ pressed }) => [styles.leadPressable, { opacity: pressed ? .84 : 1 }]}>
      <ArticleImage article={article} variant="lead" />
      <View style={styles.leadOverlay} />
      <View style={styles.leadCopy}>
        <View style={styles.leadTag}><Text style={[styles.leadTagText, { color: palette.accent }]}>{article.category || "FEATURED"}</Text></View>
        {snapshotStatus ? <Text style={[styles.savedStoryStatus, { color: "#FFFFFF" }]}>{snapshotStatus}</Text> : null}
        <Text numberOfLines={3} style={styles.leadTitle}>{article.title}</Text>
        <View style={styles.leadMeta}><Text numberOfLines={1} style={styles.leadSource}>{article.source}</Text><Text style={styles.leadAge}>{formatArticleAge(article.publishedAt)}</Text></View>
      </View>
    </Pressable>
    <View style={[styles.leadFooter, { borderTopColor: palette.border }]}>
      <Text numberOfLines={1} style={[styles.readHint, { color: palette.muted }]}>{article.description || "Open the original story to read more."}</Text>
      <Pressable onPress={onBookmark} accessibilityLabel={saved ? "Remove article bookmark" : "Save article"} style={[styles.bookmarkButton, { backgroundColor: saved ? palette.accentSoft : palette.cardAlt }]}><AppIcon name={saved ? "bookmark" : "bookmark-border"} color={palette.accent} size={19} /></Pressable>
    </View>
  </Card>;
}

function CompactArticle({ article, saved, snapshotStatus, index, onBookmark, onOpen }: { article: Article; saved: boolean; snapshotStatus?: string; index: number; onBookmark: () => void; onOpen: () => void }) {
  const palette = useStuTorPalette();
  return <Card index={index} style={[styles.compactCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Read ${article.title}`} style={({ pressed }) => [styles.compactPressable, { opacity: pressed ? .78 : 1 }]}>
      <ArticleImage article={article} variant="compact" />
      <View style={styles.compactCopy}>
        <View style={styles.compactMeta}><Text numberOfLines={1} style={[styles.compactSource, { color: palette.accent }]}>{article.source}</Text><Text style={[styles.compactAge, { color: palette.muted }]}>{formatArticleAge(article.publishedAt)}</Text></View>
        <Text numberOfLines={3} style={[styles.compactTitle, { color: palette.text }]}>{article.title}</Text>
        <Text numberOfLines={1} style={[styles.compactCategory, { color: palette.muted }]}>{snapshotStatus || article.category || "Daily briefing"}</Text>
      </View>
    </Pressable>
    <Pressable onPress={onBookmark} accessibilityLabel={saved ? "Remove article bookmark" : "Save article"} style={styles.compactBookmark}><AppIcon name={saved ? "bookmark" : "bookmark-border"} color={saved ? palette.accent : palette.muted} size={19} /></Pressable>
  </Card>;
}

function StoryCard({ article, saved, snapshotStatus, onBookmark, onOpen }: { article: Article; saved: boolean; snapshotStatus?: string; onBookmark: () => void; onOpen: () => void }) {
  const palette = useStuTorPalette();
  return <Pressable onPress={onOpen} style={[styles.storyCard, { backgroundColor: palette.card, borderColor: palette.border }]}><ArticleImage article={article} variant="story" /><Text numberOfLines={3} style={[styles.storyTitle, { color: palette.text }]}>{article.title}</Text>{snapshotStatus ? <Text style={[styles.savedStoryStatus, { color: palette.accent }]}>{snapshotStatus}</Text> : null}<View style={styles.storyMeta}><Text numberOfLines={1} style={[styles.storySource, { color: palette.accent }]}>{article.source}</Text><Pressable onPress={onBookmark} hitSlop={8}><AppIcon name={saved ? "bookmark" : "bookmark-border"} color={palette.accent} size={18} /></Pressable></View></Pressable>;
}

function SectionHeading({ label, title, palette }: { label: string; title: string; palette: ReturnType<typeof useStuTorPalette> }) {
  return <View style={styles.feedSectionHeading}><View><Text style={[styles.sectionKicker, { color: palette.accent }]}>{label}</Text><Text style={[styles.sectionTitle, { color: palette.text }]}>{title}</Text></View><View style={[styles.sectionRuleShort, { backgroundColor: palette.accent }]} /></View>;
}

function CarouselCard({ article, saved, snapshotStatus, onBookmark, onOpen }: { article: Article; saved: boolean; snapshotStatus?: string; onBookmark: () => void; onOpen: () => void }) {
  const palette = useStuTorPalette();
  return <Card style={[styles.carouselCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Read ${article.title}`} style={styles.carouselPressable}>
      <ArticleImage article={article} variant="carousel" />
      <View style={styles.carouselCopy}>
        <Text style={[styles.carouselCategory, { color: palette.accent }]}>{snapshotStatus || article.category || "FEATURED"}</Text>
        <Text numberOfLines={3} style={[styles.carouselCardTitle, { color: palette.text }]}>{article.title}</Text>
        <Text numberOfLines={1} style={[styles.carouselSource, { color: palette.muted }]}>{article.source} · {formatArticleAge(article.publishedAt)}</Text>
      </View>
    </Pressable>
    <Pressable onPress={onBookmark} accessibilityLabel={saved ? "Remove article bookmark" : "Save article"} style={[styles.carouselBookmark, { backgroundColor: palette.accentSoft }]}><AppIcon name={saved ? "bookmark" : "bookmark-border"} color={palette.accent} size={19} /></Pressable>
  </Card>;
}

function InAppStory({ article, content, palette, loading, failed, saved, onSave }: { article: Article; content: ArticleReaderContent | null; palette: ReturnType<typeof useStuTorPalette>; loading: boolean; failed: string; saved: boolean; onSave: () => void }) {
  const insets = useSafeAreaInsets();
  const [language, setLanguage] = useState("en");
  const [translated, setTranslated] = useState<string[] | null>(null);
  const [translationLoading, setTranslationLoading] = useState(false);
  const [translationError, setTranslationError] = useState("");
  const translationRequestId = useRef(0);
  const paragraphs = content?.paragraphs?.length ? content.paragraphs : [];
  const isPreviewOnly = paragraphs.length === 0;
  const storyTitle = (content?.title || article.title).trim();
  const bodyParagraphs = paragraphs.length ? paragraphs : (article.description?.trim() ? [article.description.trim()] : []);
  const sourceText = [storyTitle, ...bodyParagraphs].filter(Boolean).join("\n\n");
  const languages = [{ code: "en", label: "English" }, { code: "bn", label: "বাংলা" }, { code: "ar", label: "العربية" }, { code: "es", label: "Español" }, { code: "fr", label: "Français" }];

  useEffect(() => {
    translationRequestId.current += 1;
    setLanguage("en");
    setTranslated(null);
    setTranslationError("");
    setTranslationLoading(false);
  }, [article.id, sourceText]);

  const chooseLanguage = async (code: string) => {
    if (!sourceText || translationLoading) return;
    if (code === "en") {
      translationRequestId.current += 1;
      setLanguage("en");
      setTranslated(null);
      setTranslationError("");
      return;
    }
    if (code === language && !translationError) {
      translationRequestId.current += 1;
      setLanguage("");
      setTranslated(null);
      setTranslationError("");
      return;
    }
    const request = ++translationRequestId.current;
    setLanguage(code);
    setTranslationLoading(true);
    setTranslationError("");
    try {
      const result = await translateArticleText(sourceText, code);
      if (request !== translationRequestId.current) return;
      const next = splitArticleTranslationParagraphs(result);
      if (!next.length) throw new Error("Translation returned no text. Tap the language again to retry.");
      next[0] = cleanTranslatedArticleTitle(next[0], storyTitle);
      setTranslated(next);
    } catch (cause) {
      if (request === translationRequestId.current) {
        setTranslationError(cause instanceof Error ? cause.message : "Translation failed. Tap the language again to retry.");
        setTranslated(null);
      }
    } finally {
      if (request === translationRequestId.current) setTranslationLoading(false);
    }
  };

  const translatedTitle = translated?.[0] || storyTitle;
  const visibleParagraphs = translated?.length ? translated.slice(1) : bodyParagraphs;
  return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.inAppStory, { paddingBottom: Math.max(58, insets.bottom + 28) }]}>
    <ArticleImage article={{ ...article, imageUrl: content?.imageUrl || article.imageUrl }} variant="reader" />
    <Text style={[styles.readerEyebrow, { color: palette.accent }]}>{paragraphs.length ? "FULL STORY" : `PREVIEW FROM ${article.source}`} · {formatArticleAge(content?.publishedAt || article.publishedAt)}</Text>
    <Text style={[styles.inAppStoryTitle, { color: palette.text }]}>{translatedTitle}</Text>
    <Pressable onPress={onSave} accessibilityRole="button" accessibilityLabel={saved ? "Remove article from saved stories" : "Save article for offline reading"} style={[styles.readerSaveButton, { backgroundColor: saved ? palette.accentSoft : palette.accent, borderColor: palette.accent }]}>
      <AppIcon name={saved ? "bookmark" : "bookmark-border"} size={18} color={saved ? palette.accent : "#FFFFFF"} />
      <Text style={[styles.readerSaveText, { color: saved ? palette.accent : "#FFFFFF" }]}>{saved ? "Saved for offline reading" : "Save for offline reading"}</Text>
    </Pressable>
    <Text style={[styles.translateLabel, { color: palette.muted }]}>{isPreviewOnly ? "TRANSLATE THIS PREVIEW" : "TRANSLATE THIS STORY"}</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.languageRail}>
      {languages.map((item) => <Pressable key={item.code} accessibilityRole="button" accessibilityLabel={`Translate ${isPreviewOnly ? "preview" : "story"} into ${item.label}`} disabled={!sourceText || translationLoading} onPress={() => void chooseLanguage(item.code)} style={[styles.languageChip, { backgroundColor: language === item.code ? palette.accent : palette.cardAlt, borderColor: language === item.code ? palette.accent : palette.border, opacity: !sourceText || translationLoading ? .55 : 1 }]}>
        <Text style={[styles.languageText, { color: language === item.code ? "#FFFFFF" : palette.text }]}>{item.label}</Text>
      </Pressable>)}
    </ScrollView>
    {translationLoading ? <View style={styles.translationStatus}><ActivityIndicator color={palette.accent} /><Text style={[styles.loadingText, { color: palette.muted }]}>Translating {isPreviewOnly ? "the preview" : "the story"}…</Text></View> : null}
    {loading ? <View style={styles.readerLoading}><ActivityIndicator color={palette.accent} /><Text style={[styles.loadingText, { color: palette.muted }]}>Loading the full story…</Text></View> : null}
    <View style={styles.readerParagraphs}>{visibleParagraphs.map((paragraph, index) => <Text key={`${index}-${paragraph.slice(0, 12)}`} style={[styles.inAppStoryDescription, { color: palette.muted }]}>{paragraph}</Text>)}</View>
    {translationError ? <Text style={[styles.readerNotice, { color: palette.error }]}>{translationError}</Text> : null}
    {failed ? <View style={[styles.readerFailure, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><Text style={[styles.readerNotice, { color: palette.muted }]}>{failed}</Text></View> : null}
  </ScrollView>;
}
function ArticleImage({ article, variant }: { article: Article; variant: "lead" | "compact" | "story" | "carousel" | "reader" }) {
  const palette = useStuTorPalette();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { setAttempt(0); }, [article.id, article.imageUrl]);
  const isLead = variant === "lead";
  const imageStyle = variant === "lead" ? styles.leadImage : variant === "compact" ? styles.compactImage : variant === "story" ? styles.storyImage : variant === "carousel" ? styles.carouselImage : styles.readerImage;
  const fallbackStyle = variant === "lead" ? styles.leadImageFallback : variant === "compact" ? styles.compactFallback : variant === "story" ? styles.storyImageFallback : variant === "carousel" ? styles.carouselImageFallback : styles.readerImageFallback;
  const proxyUrl = articleImageProxyUrl(article.imageUrl);
  const imageCandidates = Platform.OS === "web" ? [proxyUrl, article.imageUrl] : [article.imageUrl, proxyUrl];
  const imageUri = imageCandidates[attempt];
  if (!imageUri) return <View style={[fallbackStyle, { backgroundColor: palette.accentSoft }]}><AppIcon name={isLead ? "auto-stories" : "article"} color={palette.accent} size={isLead ? 38 : 28} /></View>;
  return <Image source={{ uri: imageUri }} onError={() => setAttempt((value) => Math.min(value + 1, 2))} resizeMethod="resize" resizeMode={variant === "reader" ? "contain" : "cover"} style={imageStyle} />;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minHeight: 0 },
  scroll: { padding: 16, paddingBottom: 124, gap: 16 },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingTop: 2 },
  kicker: { fontSize: 10, fontWeight: "900", letterSpacing: 1.55 },
  title: { fontSize: 30, lineHeight: 35, fontWeight: "900", letterSpacing: -0.8, marginTop: 3 },
  savedButton: { minHeight: 38, borderRadius: 19, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12 },
  savedButtonText: { fontSize: 11, fontWeight: "900" },
  masthead: { minHeight: 112, borderRadius: 18, borderWidth: 1, padding: 15, paddingLeft: 20, overflow: "hidden", flexDirection: "row", alignItems: "center", position: "relative" },
  mastheadRule: { position: "absolute", top: 0, bottom: 0, left: 0, width: 5 },
  mastheadCopy: { flex: 1, gap: 4, zIndex: 1 },
  mastheadMeta: { flexDirection: "row", alignItems: "center", gap: 9 },
  mastheadEyebrow: { fontSize: 9, letterSpacing: 1.25, fontWeight: "900" },
  mastheadDate: { fontSize: 9, letterSpacing: .65, fontWeight: "800" },
  mastheadTitle: { fontSize: 24, lineHeight: 28, fontWeight: "900", letterSpacing: -0.6 },
  mastheadSub: { fontSize: 12, lineHeight: 17, fontWeight: "600" },
  mastheadMark: { width: 48, height: 48, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center", zIndex: 1 },
  printTexture: { position: "absolute", width: 122, height: 100, right: -10, top: 7, opacity: .55, transform: [{ rotate: "-12deg" }] },
  textureLine: { position: "absolute", left: 0, right: 0, top: 18, height: 1 },
  textureDot: { position: "absolute", width: 5, height: 5, borderRadius: 3, top: 60, left: 23 },
  textureDotTwo: { top: 78, left: 76, width: 4, height: 4 },
  searchBox: { minHeight: 52, borderRadius: 17, borderWidth: 1, flexDirection: "row", alignItems: "center", paddingHorizontal: 15, gap: 10 },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 10 },
  filterButton: { minHeight: 62, borderRadius: 17, borderWidth: 1, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 10 },
  filterIcon: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  filterCopy: { flex: 1, gap: 2 },
  filterEyebrow: { fontSize: 9, letterSpacing: 1.15, fontWeight: "900" },
  filterLabel: { fontSize: 15, fontWeight: "900" },
  categoryRail: { gap: 8, paddingRight: 12 },
  categoryChip: { minHeight: 36, borderRadius: 18, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12 },
  categoryText: { fontSize: 12, fontWeight: "800" },
  errorCard: { borderWidth: 1, borderRadius: 16, padding: 13, flexDirection: "row", alignItems: "center", gap: 8 },
  errorText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: "700" },
  retry: { fontSize: 13, fontWeight: "900" },
  loading: { alignItems: "center", justifyContent: "center", paddingVertical: 70, gap: 10 },
  loadingText: { fontSize: 13, fontWeight: "700" },
  feedLoadingBar: { minHeight: 42, borderRadius: 14, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 12 },
  feedLoadingText: { fontSize: 12, fontWeight: "800" },
  sectionHeading: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginTop: 2 },
  feedSectionHeading: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginTop: 10 },
  sectionRuleShort: { width: 34, height: 3, marginBottom: 5 },
  sectionKicker: { fontSize: 10, letterSpacing: 1.4, fontWeight: "900" },
  sectionTitle: { fontSize: 21, lineHeight: 26, fontWeight: "900", letterSpacing: -0.3, marginTop: 3 },
  updateStamp: { flexDirection: "row", alignItems: "center", gap: 4, paddingBottom: 2 },
  updateText: { fontSize: 11, fontWeight: "800" },
  feedModeRail: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: -6, marginBottom: 2 },
  sectionRule: { height: 1, flexDirection: "row", alignItems: "center", marginTop: -5 },
  sectionRuleAccent: { width: 42, height: 2 },
  sectionRuleText: { marginLeft: 8, fontSize: 9, letterSpacing: 1.1, fontWeight: "800" },
  storySectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 2 },
  storySectionHint: { fontSize: 11, fontWeight: "800" },
  carouselSection: { gap: 9 },
  carouselTitle: { fontSize: 18, lineHeight: 22, fontWeight: "900", marginTop: 3 },
  carouselRail: { gap: 10, paddingRight: 16 },
  carouselCard: { width: 294, minHeight: 194, padding: 10, overflow: "hidden", position: "relative" },
  carouselPressable: { flexDirection: "row", gap: 11, paddingRight: 28 },
  carouselCopy: { flex: 1, justifyContent: "center", gap: 7 },
  carouselCategory: { fontSize: 10, fontWeight: "900", letterSpacing: 1, textTransform: "uppercase" },
  carouselCardTitle: { fontSize: 17, lineHeight: 22, fontWeight: "900" },
  carouselSource: { fontSize: 10, fontWeight: "800", textTransform: "uppercase" },
  carouselBookmark: { position: "absolute", right: 10, bottom: 10, width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  carouselDots: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 5 },
  carouselDot: { width: 6, height: 6, borderRadius: 3 },
  modeLabel: { fontSize: 10, letterSpacing: 1.1, fontWeight: "900", marginBottom: -8 },
  modeRail: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 18 },
  modeChip: { minHeight: 36, borderRadius: 18, borderWidth: 1, paddingHorizontal: 13, alignItems: "center", justifyContent: "center" },
  modeChipText: { fontSize: 12, fontWeight: "900" },
  storyRail: { gap: 10, paddingRight: 16 },
  storyCard: { width: 178, minHeight: 218, borderRadius: 17, borderWidth: 1, padding: 9, gap: 8 },
  storyImage: { width: "100%", height: 108, borderRadius: 12, backgroundColor: "#E5E7EB" },
  carouselImage: { width: 118, height: 172, borderRadius: 12, backgroundColor: "#E5E7EB" },
  carouselImageFallback: { width: 118, height: 172, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  storyImageFallback: { width: "100%", height: 108, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  storyTitle: { fontSize: 14, lineHeight: 18, fontWeight: "900", flex: 1 },
  storyMeta: { flexDirection: "row", alignItems: "center", gap: 6 },
  storySource: { flex: 1, fontSize: 9, fontWeight: "900", textTransform: "uppercase" },
  leadCard: { padding: 0, overflow: "hidden" },
  leadPressable: { height: 310, position: "relative", justifyContent: "flex-end" },
  absoluteFill: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  leadImage: { ...StyleSheet.absoluteFill, width: "100%", height: "100%" },
  leadImageFallback: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  leadOverlay: { ...StyleSheet.absoluteFill, backgroundColor: "#07112699" },
  leadCopy: { padding: 18, gap: 9 },
  leadTag: { alignSelf: "flex-start", backgroundColor: "#FFFFFF", borderRadius: 7, paddingHorizontal: 8, paddingVertical: 5 },
  leadTagText: { fontSize: 10, fontWeight: "900", textTransform: "uppercase", letterSpacing: .7 },
  savedStoryStatus: { alignSelf: "flex-start", color: "#FFFFFF", fontSize: 9, fontWeight: "900", letterSpacing: .7, backgroundColor: "#071126AA", paddingHorizontal: 7, paddingVertical: 4, borderRadius: 6 },
  leadTitle: { color: "#FFFFFF", fontSize: 25, lineHeight: 30, fontWeight: "900", letterSpacing: -0.4 },
  leadMeta: { flexDirection: "row", alignItems: "center", gap: 9 },
  leadSource: { color: "#E5EEFF", flex: 1, fontSize: 11, fontWeight: "800", textTransform: "uppercase", letterSpacing: .5 },
  leadAge: { color: "#D5E3FF", fontSize: 11, fontWeight: "700" },
  leadFooter: { minHeight: 66, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  readHint: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "600" },
  bookmarkButton: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  secondaryList: { gap: 10 },
  compactCard: { padding: 0, overflow: "hidden", position: "relative" },
  compactPressable: { minHeight: 112, padding: 10, paddingRight: 44, flexDirection: "row", gap: 12 },
  compactImage: { width: 92, height: 92, borderRadius: 14, backgroundColor: "#E5E7EB" },
  compactFallback: { width: 92, height: 92, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  compactCopy: { flex: 1, gap: 5, justifyContent: "center" },
  compactMeta: { flexDirection: "row", alignItems: "center", gap: 6 },
  compactSource: { flex: 1, fontSize: 10, fontWeight: "900", textTransform: "uppercase", letterSpacing: .4 },
  compactAge: { fontSize: 10, fontWeight: "700" },
  compactTitle: { fontSize: 15, lineHeight: 19, fontWeight: "900" },
  compactCategory: { fontSize: 11, fontWeight: "700", textTransform: "capitalize" },
  compactBookmark: { position: "absolute", right: 12, top: 12, width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", padding: 30, gap: 10 },
  emptyIcon: { width: 58, height: 58, borderRadius: 20, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  emptyTitle: { fontSize: 18, fontWeight: "900" },
  emptyBody: { fontSize: 14, lineHeight: 20, textAlign: "center" },
  attribution: { fontSize: 11, lineHeight: 16, textAlign: "center", paddingHorizontal: 10, marginTop: 1 },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#07112699" },
  filterSheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, borderWidth: 1, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 30, shadowColor: "#000", shadowOpacity: .2, shadowRadius: 18, shadowOffset: { width: 0, height: -6 }, elevation: 12 },
  sheetHandle: { alignSelf: "center", width: 38, height: 4, borderRadius: 2, backgroundColor: "#9CA3AF55", marginBottom: 18 },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  sheetEyebrow: { fontSize: 10, letterSpacing: 1.35, fontWeight: "900" },
  sheetTitle: { fontSize: 24, lineHeight: 29, fontWeight: "900", letterSpacing: -0.5, marginTop: 3 },
  sheetClose: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  sheetBody: { fontSize: 13, lineHeight: 18, fontWeight: "600", marginTop: 7, marginBottom: 18 },
  topicGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
  topicOption: { width: "48.5%", minHeight: 58, borderRadius: 15, borderWidth: 1, padding: 9, flexDirection: "row", alignItems: "center", gap: 8 },
  topicIcon: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  topicLabel: { flex: 1, fontSize: 14, fontWeight: "800" },
  interestsButton: { minHeight: 54, borderRadius: 15, borderWidth: 1, marginTop: 18, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  interestsButtonText: { flex: 1, fontSize: 14, fontWeight: "900" },
  interestsSheet: { padding: 18, paddingBottom: 40, gap: 14 },
  readerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  readerTitle: { fontSize: 26, lineHeight: 31, fontWeight: "900", letterSpacing: -0.5, marginTop: 3 },
  interestList: { gap: 10 },
  interestOption: { minHeight: 62, borderRadius: 16, borderWidth: 1, padding: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  doneButton: { minHeight: 48, borderRadius: 16, paddingHorizontal: 20, alignItems: "center", justifyContent: "center", marginTop: 8 },
  doneButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
  reader: { flex: 1 },
  readerToolbar: { minHeight: 62, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  readerClose: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  readerToolbarSave: { minHeight: 34, borderRadius: 11, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  readerToolbarSaveText: { fontSize: 11, fontWeight: "900" },
  readerToolbarTitle: { flex: 1, fontSize: 14, fontWeight: "800" },
  readerLoading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  readerFallback: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 12 },
  inAppStory: { paddingHorizontal: 22, paddingTop: 18, paddingBottom: 58, gap: 18 },
  readerImage: { width: "100%", height: 220, borderRadius: 18, backgroundColor: "#E5E7EB" },
  readerImageFallback: { width: "100%", height: 220, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  readerEyebrow: { fontSize: 11, fontWeight: "900", textTransform: "uppercase", letterSpacing: .6 },
  inAppStoryTitle: { fontSize: 28, lineHeight: 34, fontWeight: "900", letterSpacing: -.6 },
  readerSaveButton: { minHeight: 46, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  readerSaveText: { fontSize: 13, fontWeight: "900" },
  inAppStoryDescription: { fontSize: 18, lineHeight: 29, fontWeight: "500", letterSpacing: 0.05 },
  readerParagraphs: { gap: 20 },
  translateLabel: { fontSize: 10, fontWeight: "900", letterSpacing: 1.1, marginTop: 2 },
  languageRail: { gap: 8, paddingRight: 12 },
  languageChip: { borderWidth: 1, borderRadius: 16, minHeight: 34, justifyContent: "center", paddingHorizontal: 12 },
  languageText: { fontSize: 12, fontWeight: "800" },
  translationStatus: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8 },
  readerNotice: { fontSize: 12, lineHeight: 18, fontWeight: "700", textAlign: "center", marginTop: 8 },
  readerFailure: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 10 },
  readerRetry: { minHeight: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  readerRetryText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  saveToast: { position: "absolute", left: 18, right: 18, bottom: 92, minHeight: 58, borderRadius: 18, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 10, shadowColor: "#000", shadowOpacity: .2, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 10 },
  saveToastTitle: { fontSize: 14, fontWeight: "900" },
  saveToastBody: { fontSize: 12, fontWeight: "700", marginTop: 2 },
});
