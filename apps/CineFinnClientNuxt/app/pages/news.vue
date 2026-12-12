<template>
	<div class="news-page" data-bs-theme="dark">
		<div class="news-glow" aria-hidden="true"></div>

		<!-- ── Hero ─────────────────────────────────────────────────────────── -->
		<header class="news-hero">
			<div class="hero-grid" aria-hidden="true"></div>
			<div class="container position-relative">
				<div class="row align-items-center g-4 g-lg-5">
					<div class="col-lg-7">
						<div class="news-kicker">
							<span class="kicker-dot"></span>
							CineFinn Newsroom
						</div>
						<h1 class="news-title">
							<span class="title-line">Everything new</span>
							<span class="title-line"
								>at <span class="title-accent">CineFinn<span class="title-dot">.</span></span></span
							>
						</h1>
						<p class="news-lede">
							Release notes, feature announcements and the occasional look behind the scenes. A running record of all the things that make your cinema
							a little better.
						</p>
						<div class="d-flex flex-wrap align-items-center gap-3">
							<button type="button" class="btn btn-news" @click="scrollToUpdates">
								Browse the changelog
								<font-awesome-icon :icon="['fas', 'down-long']" />
							</button>
							<a class="hero-status" href="https://status.cinema.jodu555.de" target="_blank" rel="noopener">
								<span class="status-dot"></span>
								All systems operational
								<font-awesome-icon :icon="['fas', 'up-long']" class="status-arrow" />
							</a>
						</div>
					</div>

					<div class="col-lg-5 d-none d-lg-block">
						<div class="glance-card">
							<div class="glance-orbit orbit-one" aria-hidden="true"></div>
							<div class="glance-orbit orbit-two" aria-hidden="true"></div>

							<div class="glance-head">
								<span class="glance-eyebrow">Newsroom at a glance</span>
								<span class="stable-pill"><span class="status-dot"></span> Stable</span>
							</div>

							<div class="glance-release">
								<span class="glance-label">Current release</span>
								<span class="glance-version">v{{ clientVersion }}</span>
							</div>

							<div class="glance-rows">
								<div class="glance-row">
									<span>Last update</span>
									<span>{{ formatLongDate(latestPost.date) }}</span>
								</div>
								<div class="glance-row">
									<span>Published</span>
									<span>{{ updates.length }} release notes</span>
								</div>
							</div>

							<div class="glance-status">
								<span class="status-pulse"><span></span></span>
								<div>
									<strong>Everything is running</strong>
									<small>API · Streaming · Image delivery</small>
								</div>
							</div>

							<button type="button" class="glance-action" @click="openPost(latestPost)">
								Read the latest update
								<font-awesome-icon :icon="['fas', 'chevron-right']" />
							</button>
						</div>
					</div>
				</div>
			</div>
		</header>

		<!-- ── Updates ──────────────────────────────────────────────────────── -->
		<main id="updates" class="news-main">
			<div class="container">
				<div class="updates-toolbar">
					<div>
						<p class="section-eyebrow">The changelog</p>
						<h2 class="section-title">Latest updates</h2>
					</div>

					<div class="filter-pills" role="group" aria-label="Filter updates by category">
						<button
							v-for="filter in filters"
							:key="filter.key"
							type="button"
							class="filter-pill"
							:class="{ active: activeFilter === filter.key }"
							:aria-pressed="activeFilter === filter.key"
							@click="activeFilter = filter.key"
						>
							{{ filter.label }}
							<span class="filter-count">{{ categoryCounts[filter.key] }}</span>
						</button>
					</div>
				</div>

				<div class="row g-4 g-xl-5">
					<div class="col-xl-8">
						<!-- Featured update -->
						<article
							v-if="showFeatured"
							class="featured-card"
							role="button"
							tabindex="0"
							:aria-label="`Read update: ${latestPost.title}`"
							@click="openPost(latestPost)"
							@keydown.enter.prevent="openPost(latestPost)"
							@keydown.space.prevent="openPost(latestPost)"
						>
							<div class="featured-art" :class="categoryMeta[latestPost.category].className">
								<div class="art-grid" aria-hidden="true"></div>
								<span class="art-kicker">CineFinn · Release notes</span>
								<span v-if="latestPost.version" class="art-version">v{{ latestPost.version }}</span>
								<font-awesome-icon class="art-icon" :icon="categoryMeta[latestPost.category].icon" aria-hidden="true" />
								<span class="art-date">{{ formatLongDate(latestPost.date) }}</span>
								<span class="latest-badge">Latest release</span>
							</div>

							<div class="featured-body">
								<div class="meta-line">
									<span class="category-pill" :class="categoryMeta[latestPost.category].className">
										<font-awesome-icon :icon="categoryMeta[latestPost.category].icon" />
										{{ categoryMeta[latestPost.category].label }}
									</span>
									<span class="meta-separator"></span>
									<span>{{ latestPost.readTime }} min read</span>
								</div>
								<h3 class="featured-title">{{ latestPost.title }}</h3>
								<p class="featured-excerpt">{{ latestPost.excerpt }}</p>

								<div class="featured-footer">
									<div class="author">
										<span class="author-avatar">{{ latestPost.author.initials }}</span>
										<span>
											<strong>{{ latestPost.author.name }}</strong>
											<small>{{ latestPost.author.role }}</small>
										</span>
									</div>
									<span class="read-link">
										Read the update
										<font-awesome-icon :icon="['fas', 'chevron-right']" />
									</span>
								</div>
							</div>
						</article>

						<!-- Filtered feed -->
						<div v-auto-animate class="update-feed">
							<article
								v-for="update in feedPosts"
								:key="update.id"
								class="update-row"
								role="button"
								tabindex="0"
								:aria-label="`Read update: ${update.title}`"
								@click="openPost(update)"
								@keydown.enter.prevent="openPost(update)"
								@keydown.space.prevent="openPost(update)"
							>
								<div class="update-date">
									<span class="update-day">{{ getDateParts(update.date).day }}</span>
									<span class="update-month">{{ getDateParts(update.date).month }}</span>
								</div>

								<div class="update-content">
									<div class="update-topline">
										<span class="category-pill" :class="categoryMeta[update.category].className">
											<font-awesome-icon :icon="categoryMeta[update.category].icon" />
											{{ categoryMeta[update.category].label }}
										</span>
										<span v-if="update.version" class="version-tag">v{{ update.version }}</span>
										<span class="update-readtime">
											<font-awesome-icon :icon="['fas', 'clock']" />
											{{ update.readTime }} min
										</span>
									</div>

									<h3 class="update-title">{{ update.title }}</h3>
									<p class="update-excerpt">{{ update.excerpt }}</p>

									<div class="update-footer">
										<span class="update-author">By {{ update.author.name }}</span>
										<span class="read-link">
											Read more
											<font-awesome-icon :icon="['fas', 'chevron-right']" />
										</span>
									</div>
								</div>
							</article>

							<div v-if="feedPosts.length === 0" class="feed-empty">
								<font-awesome-icon :icon="['fas', 'filter']" size="2x" />
								<p>No updates in this category yet. Try another filter.</p>
								<button type="button" class="btn btn-news btn-news-sm" @click="activeFilter = 'all'">Show all updates</button>
							</div>
						</div>
					</div>

					<!-- ── Sidebar ────────────────────────────────────────────────── -->
					<aside class="col-xl-4">
						<div class="side-stack">
							<section class="side-card release-summary">
								<div class="side-card-head">
									<span class="side-eyebrow">Current release</span>
									<span class="up-to-date"><font-awesome-icon :icon="['fas', 'check-circle']" /> Up to date</span>
								</div>
								<div class="release-version">v{{ clientVersion }}</div>
								<p class="side-copy">You are running the latest stable build of CineFinn. No action needed — just keep watching.</p>
								<div class="release-track" aria-hidden="true"><span></span></div>
								<button type="button" class="side-link" @click="scrollToUpdates">
									View the latest release notes
									<font-awesome-icon :icon="['fas', 'chevron-right']" />
								</button>
							</section>

							<section class="side-card">
								<div class="side-card-head">
									<span class="side-eyebrow">Browse by topic</span>
									<font-awesome-icon :icon="['fas', 'filter']" class="side-head-icon" />
								</div>

								<div class="category-list">
									<button type="button" class="category-row" :class="{ active: activeFilter === 'all' }" @click="activeFilter = 'all'">
										<span class="category-indicator all"></span>
										<span class="category-name">All updates</span>
										<span class="category-count">{{ categoryCounts.all }}</span>
										<font-awesome-icon :icon="['fas', 'chevron-right']" class="category-arrow" />
									</button>
									<button
										v-for="category in categoryKeys"
										:key="category"
										type="button"
										class="category-row"
										:class="{ active: activeFilter === category }"
										@click="activeFilter = activeFilter === category ? 'all' : category"
									>
										<span class="category-indicator" :class="categoryMeta[category].className"></span>
										<span class="category-name">{{ categoryMeta[category].plural }}</span>
										<span class="category-count">{{ categoryCounts[category] }}</span>
										<font-awesome-icon :icon="['fas', 'chevron-right']" class="category-arrow" />
									</button>
								</div>
							</section>

							<section class="side-card status-card">
								<div class="status-head">
									<span class="status-pulse"><span></span></span>
									<div>
										<strong>All systems operational</strong>
										<small>Status snapshot</small>
									</div>
								</div>

								<div class="status-list">
									<div class="status-row">
										<span>API</span>
										<span class="status-ok">Operational</span>
									</div>
									<div class="status-row">
										<span>Streaming</span>
										<span class="status-ok">Operational</span>
									</div>
									<div class="status-row">
										<span>Image delivery</span>
										<span class="status-ok">Operational</span>
									</div>
								</div>

								<a class="side-link" href="https://status.cinema.jodu555.de" target="_blank" rel="noopener">
									Open the status page
									<font-awesome-icon :icon="['fas', 'up-long']" />
								</a>
							</section>
						</div>
					</aside>
				</div>
			</div>
		</main>

		<!-- ── Article reader ───────────────────────────────────────────────── -->
		<Teleport to="body">
			<Transition name="news-modal">
				<div v-if="selectedPost" class="news-modal" @click.self="closePost">
					<article
						ref="modalRef"
						class="news-modal-dialog"
						role="dialog"
						aria-modal="true"
						:aria-labelledby="`article-title-${selectedPost.id}`"
						tabindex="-1"
					>
						<div class="modal-banner" :class="categoryMeta[selectedPost.category].className">
							<div class="art-grid" aria-hidden="true"></div>
							<div class="modal-banner-top">
								<span class="modal-brand">CineFinn · Newsroom</span>
								<button type="button" class="modal-close" aria-label="Close article" @click="closePost">
									<font-awesome-icon :icon="['fas', 'xmark']" />
								</button>
							</div>
							<span v-if="selectedPost.version" class="modal-version">v{{ selectedPost.version }}</span>
							<span v-else class="modal-version-label">System update</span>
							<font-awesome-icon class="modal-banner-icon" :icon="categoryMeta[selectedPost.category].icon" aria-hidden="true" />
						</div>

						<div class="modal-body">
							<div class="meta-line">
								<span class="category-pill" :class="categoryMeta[selectedPost.category].className">
									<font-awesome-icon :icon="categoryMeta[selectedPost.category].icon" />
									{{ categoryMeta[selectedPost.category].label }}
								</span>
								<span class="meta-separator"></span>
								<span>{{ formatLongDate(selectedPost.date) }}</span>
								<span class="meta-separator"></span>
								<span>{{ selectedPost.readTime }} min read</span>
							</div>

							<h2 :id="`article-title-${selectedPost.id}`" class="modal-title">{{ selectedPost.title }}</h2>
							<p class="modal-lede">{{ selectedPost.excerpt }}</p>

							<div class="modal-author">
								<span class="author-avatar">{{ selectedPost.author.initials }}</span>
								<span>
									<strong>{{ selectedPost.author.name }}</strong>
									<small>{{ selectedPost.author.role }}</small>
								</span>
							</div>

							<hr class="modal-rule" />

							<p v-for="(paragraph, index) in selectedPost.body" :key="index" class="modal-paragraph">{{ paragraph }}</p>

							<div v-if="selectedPost.highlights.length > 0" class="highlight-box">
								<p class="highlight-title">In this update</p>
								<ul>
									<li v-for="highlight in selectedPost.highlights" :key="highlight">
										<font-awesome-icon :icon="['fas', 'check-circle']" />
										<span>{{ highlight }}</span>
									</li>
								</ul>
							</div>

							<div class="modal-footer">
								<span>Thanks for being part of CineFinn.</span>
								<button type="button" class="btn btn-news btn-news-sm" @click="closePost">
									Back to the newsroom
									<font-awesome-icon :icon="['fas', 'arrow-left']" />
								</button>
							</div>
						</div>
					</article>
				</div>
			</Transition>
		</Teleport>
	</div>
</template>

<script lang="ts" setup>
/*
 * Public page on purpose — no auth middleware.
 * Posts live in app/data/news.json; the shape is ready for an API feed later.
 */
import newsPosts from '~/data/news.json';

definePageMeta({
	middleware: 'may-auth',
});

useSeoMeta({
	title: 'Cinema | News',
	description: 'Release notes, feature announcements and system updates from the CineFinn team.',
	ogTitle: 'Cinema | News',
	ogDescription: 'Release notes, feature announcements and system updates from the CineFinn team.',
	ogType: 'website',
	twitterTitle: 'Cinema | News',
	twitterDescription: 'Release notes, feature announcements and system updates from the CineFinn team.',
});

useHead({
	link: [
		{ rel: 'preconnect', href: 'https://fonts.googleapis.com' },
		{ rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
		{
			rel: 'stylesheet',
			href: 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=DM+Sans:opsz,wght@9..40,300;9..40,400;9..40,500;9..40,600;9..40,700;9..40,800&display=swap',
		},
	],
});

type UpdateCategory = 'feature' | 'improvement' | 'fix' | 'maintenance';
type CategoryFilter = 'all' | UpdateCategory;

interface NewsAuthor {
	name: string;
	role: string;
	initials: string;
}

interface NewsPost {
	id: string;
	title: string;
	excerpt: string;
	category: UpdateCategory;
	date: string;
	version?: string;
	readTime: number;
	author: NewsAuthor;
	highlights: string[];
	body: string[];
}

const clientVersion = useClientVersion();

const categoryMeta: Record<UpdateCategory, { label: string; plural: string; icon: string; className: string }> = {
	feature: { label: 'Feature', plural: 'Features', icon: 'fa-solid fa-bolt', className: 'cat-feature' },
	improvement: { label: 'Improvement', plural: 'Improvements', icon: 'fa-solid fa-chart-line', className: 'cat-improvement' },
	fix: { label: 'Fix', plural: 'Fixes', icon: 'fa-solid fa-wrench', className: 'cat-fix' },
	maintenance: { label: 'Maintenance', plural: 'Maintenance', icon: 'fa-solid fa-server', className: 'cat-maintenance' },
};

const categoryKeys = Object.keys(categoryMeta) as UpdateCategory[];

const filters: { key: CategoryFilter; label: string }[] = [
	{ key: 'all', label: 'All updates' },
	{ key: 'feature', label: 'Features' },
	{ key: 'improvement', label: 'Improvements' },
	{ key: 'fix', label: 'Fixes' },
	{ key: 'maintenance', label: 'Maintenance' },
];

const updates = newsPosts as unknown as NewsPost[];

const latestPost = updates[0]!;

const activeFilter = ref<CategoryFilter>('all');
const selectedPost = ref<NewsPost | null>(null);
const modalRef = ref<HTMLElement | null>(null);

const showFeatured = computed(() => activeFilter.value === 'all');

const filteredPosts = computed(() => {
	if (activeFilter.value === 'all') return updates;
	return updates.filter((update) => update.category === activeFilter.value);
});

const feedPosts = computed(() => (showFeatured.value ? filteredPosts.value.slice(1) : filteredPosts.value));

const categoryCounts = computed<Record<CategoryFilter, number>>(() => {
	const counts: Record<CategoryFilter, number> = { all: updates.length, feature: 0, improvement: 0, fix: 0, maintenance: 0 };
	for (const update of updates) counts[update.category]++;
	return counts;
});

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function getDateParts(date: string) {
	const [year, month, day] = date.split('-').map(Number);
	return {
		day: String(day ?? 1).padStart(2, '0'),
		month: MONTHS_SHORT[(month ?? 1) - 1] ?? '',
		year: year ?? 0,
		monthIndex: (month ?? 1) - 1,
	};
}

function formatLongDate(date: string) {
	const parts = getDateParts(date);
	return `${MONTHS_LONG[parts.monthIndex] ?? ''} ${Number(parts.day)}, ${parts.year}`;
}

function openPost(post: NewsPost) {
	selectedPost.value = post;
}

function closePost() {
	selectedPost.value = null;
}

function scrollToUpdates() {
	document.getElementById('updates')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function handleKeydown(event: KeyboardEvent) {
	if (event.key === 'Escape' && selectedPost.value) closePost();
}

watch(selectedPost, async (post) => {
	if (!import.meta.client) return;
	document.body.style.overflow = post ? 'hidden' : '';
	if (post) {
		await nextTick();
		modalRef.value?.focus();
	}
});

onMounted(() => {
	if (import.meta.client) window.addEventListener('keydown', handleKeydown);
});

onBeforeUnmount(() => {
	if (!import.meta.client) return;
	window.removeEventListener('keydown', handleKeydown);
	document.body.style.overflow = '';
});
</script>

<style scoped>
/* ── Theme ────────────────────────────────────────────────────────────────── */
.news-page,
.news-modal {
	--news-bg: oklch(0.1436 0.0152 284.32);
	--news-surface: oklch(0.18 0.016 284.32);
	--news-border: rgba(255, 255, 255, 0.09);
	--news-border-strong: rgba(255, 255, 255, 0.16);
	--news-text: oklch(0.96 0.006 284.32);
	--news-muted: oklch(0.7 0.02 284.32);
	--news-accent: #3b82f6;
	--news-accent-rgb: 59, 130, 246;
	--news-accent-deep: #2563eb;
	--news-accent-light: #8ab4ff;
	--news-accent-pale: #b6d0ff;
	--news-green: #43d17c;
	--news-radius: 18px;
}

.news-page {
	position: relative;
	min-height: 100vh;
	overflow: hidden;
	background: var(--news-bg);
	color: var(--news-text);
	font-family: 'DM Sans', var(--bs-body-font-family);
	padding-bottom: 4rem;
}

.news-page ::selection {
	background: rgba(var(--news-accent-rgb), 0.45);
	color: #fff;
}

.news-glow {
	position: absolute;
	top: -28rem;
	left: 50%;
	width: 80rem;
	height: 80rem;
	transform: translateX(-50%);
	background: radial-gradient(circle, rgba(var(--news-accent-rgb), 0.16) 0%, rgba(var(--news-accent-rgb), 0.03) 42%, transparent 68%);
	pointer-events: none;
}

/* ── Hero ─────────────────────────────────────────────────────────────────── */
.news-hero {
	position: relative;
	padding: clamp(3.5rem, 7vw, 6rem) 0 clamp(3rem, 5vw, 4.5rem);
	border-bottom: 1px solid var(--news-border);
}

.hero-grid {
	position: absolute;
	inset: 0;
	background-image:
		linear-gradient(rgba(255, 255, 255, 0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 255, 255, 0.045) 1px, transparent 1px);
	background-size: 64px 64px;
	mask-image: radial-gradient(ellipse at 50% 10%, black 10%, transparent 72%);
	-webkit-mask-image: radial-gradient(ellipse at 50% 10%, black 10%, transparent 72%);
	pointer-events: none;
}

.news-kicker {
	display: inline-flex;
	align-items: center;
	gap: 0.55rem;
	margin-bottom: 1.4rem;
	padding: 0.4rem 0.8rem;
	border: 1px solid rgba(var(--news-accent-rgb), 0.32);
	border-radius: 999px;
	background: rgba(var(--news-accent-rgb), 0.08);
	color: var(--news-accent-pale);
	font-size: 0.7rem;
	font-weight: 700;
	letter-spacing: 0.16em;
	text-transform: uppercase;
}

.kicker-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: var(--news-accent-light);
	box-shadow: 0 0 0 4px rgba(var(--news-accent-rgb), 0.16);
	animation: kicker-pulse 2.6s ease-in-out infinite;
}

@keyframes kicker-pulse {
	0%,
	100% {
		box-shadow: 0 0 0 3px rgba(var(--news-accent-rgb), 0.16);
	}
	50% {
		box-shadow: 0 0 0 7px rgba(var(--news-accent-rgb), 0);
	}
}

.news-title {
	margin: 0 0 1.35rem;
	font-family: 'Bebas Neue', 'DM Sans', sans-serif;
	font-size: clamp(3rem, 6.8vw, 6.1rem);
	font-weight: 400;
	line-height: 0.92;
	letter-spacing: 0.012em;
}

.title-line {
	display: block;
}

.title-accent {
	color: var(--news-accent);
	text-shadow: 0 0 60px rgba(var(--news-accent-rgb), 0.35);
}

.title-dot {
	color: var(--news-text);
}

.news-lede {
	max-width: 560px;
	margin-bottom: 2rem;
	color: var(--news-muted);
	font-size: clamp(1rem, 1.25vw, 1.12rem);
	line-height: 1.7;
}

.btn-news {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 0.65rem;
	padding: 0.72rem 1.35rem;
	border: 1px solid transparent;
	border-radius: 999px;
	background: linear-gradient(135deg, var(--news-accent) 0%, var(--news-accent-deep) 100%);
	color: #fff;
	font-size: 0.92rem;
	font-weight: 700;
	box-shadow: 0 10px 30px rgba(var(--news-accent-rgb), 0.28);
	transition:
		transform 0.2s ease,
		background 0.2s ease,
		box-shadow 0.2s ease;
}

.btn-news:hover,
.btn-news:focus-visible {
	background: linear-gradient(135deg, #5b9bff 0%, var(--news-accent) 100%);
	color: #fff;
	transform: translateY(-2px);
	box-shadow: 0 14px 36px rgba(var(--news-accent-rgb), 0.38);
}

.btn-news:focus-visible {
	outline: 2px solid #fff;
	outline-offset: 3px;
}

.btn-news-sm {
	padding: 0.6rem 1.1rem;
	font-size: 0.84rem;
}

.hero-status {
	display: inline-flex;
	align-items: center;
	gap: 0.6rem;
	padding: 0.7rem 0.25rem;
	color: var(--news-muted);
	font-size: 0.87rem;
	font-weight: 500;
	text-decoration: none;
	transition: color 0.2s ease;
}

.hero-status:hover {
	color: var(--news-text);
}

.status-dot {
	width: 7px;
	height: 7px;
	border-radius: 50%;
	background: var(--news-green);
	box-shadow: 0 0 0 4px rgba(67, 209, 124, 0.12);
	flex-shrink: 0;
}

.status-arrow {
	font-size: 0.66rem;
	opacity: 0.6;
}

/* ── Glance card ──────────────────────────────────────────────────────────── */
.glance-card {
	position: relative;
	overflow: hidden;
	padding: 1.6rem;
	border: 1px solid var(--news-border-strong);
	border-radius: 24px;
	background: linear-gradient(155deg, rgba(255, 255, 255, 0.045) 0%, rgba(255, 255, 255, 0.01) 45%, transparent 100%), oklch(0.17 0.016 284.32);
	box-shadow:
		0 30px 80px rgba(0, 0, 0, 0.45),
		inset 0 1px 0 rgba(255, 255, 255, 0.06);
	backdrop-filter: blur(12px);
}

.glance-orbit {
	position: absolute;
	border: 1px solid rgba(var(--news-accent-rgb), 0.18);
	border-radius: 50%;
	pointer-events: none;
}

.orbit-one {
	top: -7rem;
	right: -7rem;
	width: 20rem;
	height: 20rem;
	background: radial-gradient(circle, rgba(var(--news-accent-rgb), 0.18), transparent 66%);
}

.orbit-two {
	bottom: -10rem;
	left: -6rem;
	width: 17rem;
	height: 17rem;
	border-color: rgba(56, 189, 248, 0.16);
}

.glance-head {
	position: relative;
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 1rem;
	margin-bottom: 1.6rem;
}

.glance-eyebrow {
	color: var(--news-muted);
	font-size: 0.68rem;
	font-weight: 700;
	letter-spacing: 0.16em;
	text-transform: uppercase;
}

.stable-pill {
	display: inline-flex;
	align-items: center;
	gap: 0.45rem;
	padding: 0.28rem 0.65rem;
	border: 1px solid rgba(67, 209, 124, 0.22);
	border-radius: 999px;
	background: rgba(67, 209, 124, 0.08);
	color: #8cf0b4;
	font-size: 0.68rem;
	font-weight: 700;
	letter-spacing: 0.04em;
	text-transform: uppercase;
}

.stable-pill .status-dot {
	width: 5px;
	height: 5px;
	box-shadow: none;
}

.glance-release {
	position: relative;
	display: flex;
	align-items: flex-end;
	justify-content: space-between;
	gap: 1rem;
	margin-bottom: 1.4rem;
	padding-bottom: 1.4rem;
	border-bottom: 1px solid var(--news-border);
}

.glance-label {
	color: var(--news-muted);
	font-size: 0.8rem;
}

.glance-version {
	font-family: 'Bebas Neue', sans-serif;
	font-size: 3.2rem;
	line-height: 0.8;
	letter-spacing: 0.02em;
	background: linear-gradient(180deg, #fff 20%, #a9b8dc 100%);
	-webkit-background-clip: text;
	background-clip: text;
	-webkit-text-fill-color: transparent;
}

.glance-rows {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 0.7rem;
	margin-bottom: 1.4rem;
}

.glance-row {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 1rem;
	color: var(--news-muted);
	font-size: 0.83rem;
}

.glance-row span:last-child {
	color: var(--news-text);
	font-weight: 600;
	text-align: right;
}

.glance-status {
	position: relative;
	display: flex;
	align-items: center;
	gap: 0.8rem;
	padding: 0.85rem;
	border: 1px solid var(--news-border);
	border-radius: 14px;
	background: rgba(255, 255, 255, 0.025);
}

.status-pulse {
	position: relative;
	display: inline-flex;
	width: 10px;
	height: 10px;
	flex-shrink: 0;
}

.status-pulse span {
	position: absolute;
	inset: 0;
	border-radius: 50%;
	background: var(--news-green);
}

.status-pulse::after {
	content: '';
	position: absolute;
	inset: -4px;
	border-radius: 50%;
	border: 1px solid rgba(67, 209, 124, 0.35);
	animation: status-pulse 2.4s ease-out infinite;
}

@keyframes status-pulse {
	0% {
		transform: scale(0.8);
		opacity: 0.9;
	}
	75%,
	100% {
		transform: scale(1.9);
		opacity: 0;
	}
}

.glance-status strong,
.status-head strong {
	display: block;
	font-size: 0.84rem;
	font-weight: 600;
}

.glance-status small,
.status-head small {
	display: block;
	color: var(--news-muted);
	font-size: 0.72rem;
}

.glance-action {
	position: relative;
	display: flex;
	align-items: center;
	justify-content: space-between;
	width: 100%;
	margin-top: 1.2rem;
	padding: 0.75rem 0;
	border: 0;
	background: none;
	color: var(--news-text);
	font-size: 0.84rem;
	font-weight: 600;
	text-align: left;
	cursor: pointer;
	transition: color 0.2s ease;
}

.glance-action:hover {
	color: var(--news-accent-light);
}

.glance-action svg {
	font-size: 0.7rem;
	transition: transform 0.2s ease;
}

.glance-action:hover svg {
	transform: translateX(4px);
}

/* ── Main section ─────────────────────────────────────────────────────────── */
.news-main {
	position: relative;
	padding-top: clamp(2.5rem, 5vw, 4rem);
	scroll-margin-top: 5rem;
}

.updates-toolbar {
	display: flex;
	align-items: flex-end;
	justify-content: space-between;
	gap: 1.5rem;
	margin-bottom: 2rem;
}

.section-eyebrow {
	margin: 0 0 0.4rem;
	color: var(--news-accent-light);
	font-size: 0.7rem;
	font-weight: 700;
	letter-spacing: 0.16em;
	text-transform: uppercase;
}

.section-title {
	margin: 0;
	font-size: clamp(1.7rem, 2.6vw, 2.15rem);
	font-weight: 700;
	letter-spacing: -0.02em;
}

.filter-pills {
	display: flex;
	flex-wrap: wrap;
	gap: 0.45rem;
	justify-content: flex-end;
}

.filter-pill {
	display: inline-flex;
	align-items: center;
	gap: 0.45rem;
	padding: 0.45rem 0.8rem;
	border: 1px solid var(--news-border);
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.025);
	color: var(--news-muted);
	font-size: 0.78rem;
	font-weight: 600;
	white-space: nowrap;
	cursor: pointer;
	transition:
		color 0.2s ease,
		background 0.2s ease,
		border-color 0.2s ease,
		transform 0.2s ease;
}

.filter-pill:hover {
	color: var(--news-text);
	background: rgba(255, 255, 255, 0.06);
	transform: translateY(-1px);
}

.filter-pill.active {
	border-color: rgba(var(--news-accent-rgb), 0.42);
	background: rgba(var(--news-accent-rgb), 0.12);
	color: var(--news-accent-pale);
}

.filter-count {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-width: 18px;
	height: 18px;
	padding: 0 5px;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.09);
	color: inherit;
	font-size: 0.67rem;
	font-weight: 700;
}

.filter-pill.active .filter-count {
	background: rgba(var(--news-accent-rgb), 0.24);
}

/* ── Featured card ────────────────────────────────────────────────────────── */
.featured-card {
	overflow: hidden;
	margin-bottom: 1.25rem;
	border: 1px solid var(--news-border);
	border-radius: var(--news-radius);
	background: var(--news-surface);
	cursor: pointer;
	transition:
		transform 0.25s ease,
		border-color 0.25s ease,
		box-shadow 0.25s ease;
}

.featured-card:hover,
.featured-card:focus-visible {
	border-color: rgba(255, 255, 255, 0.2);
	transform: translateY(-3px);
	box-shadow: 0 24px 60px rgba(0, 0, 0, 0.38);
	outline: none;
}

.featured-art {
	position: relative;
	overflow: hidden;
	height: 280px;
	border-bottom: 1px solid var(--news-border);
	background:
		radial-gradient(ellipse at 82% 18%, color-mix(in srgb, var(--art-accent) 48%, transparent) 0%, transparent 52%),
		radial-gradient(ellipse at 12% 92%, rgba(56, 189, 248, 0.22) 0%, transparent 48%), linear-gradient(135deg, #161b2a 0%, #0b0e16 100%);
}

.art-grid {
	position: absolute;
	inset: 0;
	background-image:
		linear-gradient(rgba(255, 255, 255, 0.055) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 255, 255, 0.055) 1px, transparent 1px);
	background-size: 42px 42px;
	mask-image: linear-gradient(120deg, black, transparent 78%);
	-webkit-mask-image: linear-gradient(120deg, black, transparent 78%);
	pointer-events: none;
}

.art-kicker,
.art-date,
.art-version,
.art-icon,
.latest-badge {
	position: absolute;
}

.art-kicker {
	top: 1.4rem;
	left: 1.6rem;
	color: rgba(255, 255, 255, 0.64);
	font-size: 0.68rem;
	font-weight: 700;
	letter-spacing: 0.16em;
	text-transform: uppercase;
}

.art-date {
	top: 1.4rem;
	right: 1.6rem;
	color: rgba(255, 255, 255, 0.5);
	font-size: 0.74rem;
}

.art-version {
	bottom: 1.5rem;
	left: 1.5rem;
	font-family: 'Bebas Neue', sans-serif;
	font-size: clamp(4.4rem, 7vw, 6.3rem);
	line-height: 0.82;
	letter-spacing: 0.02em;
	color: #fff;
	text-shadow: 0 12px 45px rgba(0, 0, 0, 0.45);
}

.art-icon {
	top: 50%;
	right: 2.4rem;
	transform: translateY(-50%) rotate(-9deg);
	font-size: 8.5rem;
	color: var(--art-accent);
	opacity: 0.2;
	pointer-events: none;
	transition: transform 0.35s ease;
}

.featured-card:hover .art-icon {
	transform: translateY(-50%) rotate(-4deg) scale(1.04);
}

.latest-badge {
	right: 1.5rem;
	bottom: 1.5rem;
	padding: 0.38rem 0.7rem;
	border: 1px solid rgba(var(--news-accent-rgb), 0.3);
	border-radius: 999px;
	background: rgba(9, 14, 26, 0.45);
	backdrop-filter: blur(8px);
	color: rgba(255, 255, 255, 0.82);
	font-size: 0.66rem;
	font-weight: 700;
	letter-spacing: 0.08em;
	text-transform: uppercase;
}

.featured-body {
	padding: 1.5rem 1.6rem 1.4rem;
}

.meta-line {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.6rem;
	margin-bottom: 0.9rem;
	color: var(--news-muted);
	font-size: 0.78rem;
}

.meta-separator {
	width: 3px;
	height: 3px;
	border-radius: 50%;
	background: rgba(255, 255, 255, 0.25);
}

.category-pill {
	--cat-color: #9bbcff;
	--cat-soft: rgba(59, 130, 246, 0.13);
	--cat-border: rgba(59, 130, 246, 0.32);

	display: inline-flex;
	align-items: center;
	gap: 0.35rem;
	padding: 0.25rem 0.6rem;
	border: 1px solid var(--cat-border);
	border-radius: 999px;
	background: var(--cat-soft);
	color: var(--cat-color);
	font-size: 0.69rem;
	font-weight: 700;
	letter-spacing: 0.03em;
}

.category-pill svg {
	font-size: 0.62rem;
}

.featured-title {
	max-width: 28ch;
	margin: 0 0 0.7rem;
	font-size: clamp(1.4rem, 2.3vw, 1.72rem);
	font-weight: 700;
	line-height: 1.2;
	letter-spacing: -0.02em;
}

.featured-excerpt {
	max-width: 62ch;
	margin: 0 0 1.3rem;
	color: var(--news-muted);
	font-size: 0.93rem;
	line-height: 1.65;
}

.featured-footer {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 1rem;
	padding-top: 1.1rem;
	border-top: 1px solid var(--news-border);
}

.author {
	display: flex;
	align-items: center;
	gap: 0.65rem;
}

.author-avatar {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 34px;
	height: 34px;
	border: 1px solid rgba(255, 255, 255, 0.14);
	border-radius: 50%;
	background: linear-gradient(135deg, rgba(var(--news-accent-rgb), 0.6), rgba(56, 189, 248, 0.38));
	color: #fff;
	font-size: 0.66rem;
	font-weight: 800;
	letter-spacing: 0.04em;
	flex-shrink: 0;
}

.author strong,
.author small {
	display: block;
	line-height: 1.25;
}

.author strong {
	font-size: 0.8rem;
	font-weight: 600;
}

.author small {
	color: var(--news-muted);
	font-size: 0.69rem;
}

.read-link {
	display: inline-flex;
	align-items: center;
	gap: 0.4rem;
	color: var(--news-accent-light);
	font-size: 0.79rem;
	font-weight: 700;
	white-space: nowrap;
}

.read-link svg {
	font-size: 0.62rem;
	transition: transform 0.2s ease;
}

.featured-card:hover .read-link svg,
.update-row:hover .read-link svg {
	transform: translateX(4px);
}

/* ── Update feed ──────────────────────────────────────────────────────────── */
.update-feed {
	display: flex;
	flex-direction: column;
	gap: 0.85rem;
}

.update-row {
	display: flex;
	gap: 1.25rem;
	padding: 1.3rem;
	border: 1px solid var(--news-border);
	border-radius: var(--news-radius);
	background: rgba(255, 255, 255, 0.018);
	cursor: pointer;
	transition:
		background 0.2s ease,
		border-color 0.2s ease,
		transform 0.2s ease;
}

.update-row:hover,
.update-row:focus-visible {
	border-color: rgba(255, 255, 255, 0.18);
	background: rgba(255, 255, 255, 0.04);
	transform: translateY(-2px);
	outline: none;
}

.featured-card:focus-visible,
.update-row:focus-visible {
	outline: 2px solid rgba(var(--news-accent-rgb), 0.7);
	outline-offset: 3px;
}

.update-date {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: flex-start;
	width: 56px;
	min-width: 56px;
	padding-right: 1.1rem;
	border-right: 1px solid var(--news-border);
}

.update-day {
	font-family: 'Bebas Neue', sans-serif;
	font-size: 2.05rem;
	line-height: 0.9;
	color: var(--news-text);
}

.update-month {
	margin-top: 0.18rem;
	color: var(--news-muted);
	font-size: 0.66rem;
	font-weight: 700;
	letter-spacing: 0.12em;
	text-transform: uppercase;
}

.update-content {
	min-width: 0;
	flex: 1;
}

.update-topline {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 0.5rem;
	margin-bottom: 0.55rem;
}

.version-tag {
	padding: 0.2rem 0.45rem;
	border: 1px solid rgba(var(--news-accent-rgb), 0.22);
	border-radius: 5px;
	background: rgba(var(--news-accent-rgb), 0.08);
	color: var(--news-accent-light);
	font-family: 'SFMono-Regular', Consolas, monospace;
	font-size: 0.66rem;
}

.update-readtime {
	display: inline-flex;
	align-items: center;
	gap: 0.3rem;
	margin-left: auto;
	color: var(--news-muted);
	font-size: 0.7rem;
	white-space: nowrap;
}

.update-readtime svg {
	font-size: 0.63rem;
}

.update-title {
	margin: 0 0 0.4rem;
	font-size: 1.08rem;
	font-weight: 700;
	line-height: 1.3;
	letter-spacing: -0.01em;
	transition: color 0.2s ease;
}

.update-row:hover .update-title {
	color: var(--news-accent-light);
}

.update-excerpt {
	display: -webkit-box;
	margin: 0 0 0.7rem;
	overflow: hidden;
	color: var(--news-muted);
	font-size: 0.85rem;
	line-height: 1.6;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
	line-clamp: 2;
}

.update-footer {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 1rem;
}

.update-author {
	color: rgba(255, 255, 255, 0.45);
	font-size: 0.72rem;
}

.update-footer .read-link {
	color: var(--news-muted);
	font-size: 0.74rem;
}

.update-row:hover .update-footer .read-link {
	color: var(--news-accent-light);
}

.feed-empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 0.8rem;
	padding: 4rem 1.5rem;
	border: 1px dashed var(--news-border-strong);
	border-radius: var(--news-radius);
	color: var(--news-muted);
	text-align: center;
}

.feed-empty p {
	margin: 0;
	font-size: 0.9rem;
}

/* ── Sidebar ──────────────────────────────────────────────────────────────── */
.side-stack {
	display: flex;
	flex-direction: column;
	gap: 1rem;
}

.side-card {
	padding: 1.35rem;
	border: 1px solid var(--news-border);
	border-radius: var(--news-radius);
	background: rgba(255, 255, 255, 0.022);
}

.release-summary {
	background: radial-gradient(ellipse at 100% 0%, rgba(var(--news-accent-rgb), 0.16) 0%, transparent 55%), rgba(255, 255, 255, 0.022);
}

.side-card-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 1rem;
	margin-bottom: 1rem;
}

.side-eyebrow {
	color: var(--news-muted);
	font-size: 0.66rem;
	font-weight: 700;
	letter-spacing: 0.15em;
	text-transform: uppercase;
}

.side-head-icon {
	color: var(--news-muted);
	font-size: 0.72rem;
}

.up-to-date {
	display: inline-flex;
	align-items: center;
	gap: 0.35rem;
	color: #8cf0b4;
	font-size: 0.66rem;
	font-weight: 700;
}

.up-to-date svg {
	font-size: 0.66rem;
}

.release-version {
	margin-bottom: 0.45rem;
	font-family: 'Bebas Neue', sans-serif;
	font-size: 3.35rem;
	line-height: 0.9;
	letter-spacing: 0.02em;
	background: linear-gradient(180deg, #fff 15%, #a9b8dc 100%);
	-webkit-background-clip: text;
	background-clip: text;
	-webkit-text-fill-color: transparent;
}

.side-copy {
	margin: 0 0 1rem;
	color: var(--news-muted);
	font-size: 0.82rem;
	line-height: 1.6;
}

.release-track {
	height: 4px;
	margin-bottom: 0.35rem;
	overflow: hidden;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.08);
}

.release-track span {
	display: block;
	width: 100%;
	height: 100%;
	border-radius: inherit;
	background: linear-gradient(90deg, var(--news-accent), var(--news-accent-light));
	box-shadow: 0 0 12px rgba(var(--news-accent-rgb), 0.55);
}

.side-link {
	display: inline-flex;
	align-items: center;
	gap: 0.4rem;
	padding: 0.35rem 0;
	border: 0;
	background: none;
	color: var(--news-accent-light);
	font-size: 0.77rem;
	font-weight: 600;
	text-decoration: none;
	cursor: pointer;
	transition: color 0.2s ease;
}

.side-link:hover {
	color: var(--news-accent-pale);
}

.side-link svg {
	font-size: 0.6rem;
}

.category-list {
	display: flex;
	flex-direction: column;
	gap: 0.2rem;
	margin: 0 -0.4rem;
}

.category-row {
	display: flex;
	align-items: center;
	gap: 0.65rem;
	width: 100%;
	padding: 0.55rem 0.4rem;
	border: 0;
	border-radius: 9px;
	background: transparent;
	color: var(--news-muted);
	font-size: 0.83rem;
	text-align: left;
	cursor: pointer;
	transition:
		background 0.2s ease,
		color 0.2s ease;
}

.category-row:hover {
	background: rgba(255, 255, 255, 0.045);
	color: var(--news-text);
}

.category-row.active {
	background: rgba(255, 255, 255, 0.06);
	color: var(--news-text);
}

.category-indicator {
	width: 7px;
	height: 7px;
	border-radius: 50%;
	background: var(--cat-color, rgba(255, 255, 255, 0.4));
	box-shadow: 0 0 10px var(--cat-color, transparent);
	flex-shrink: 0;
}

.category-name {
	flex: 1;
}

.category-count {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-width: 19px;
	height: 19px;
	padding: 0 5px;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.06);
	color: rgba(255, 255, 255, 0.55);
	font-size: 0.65rem;
	font-weight: 700;
}

.category-arrow {
	font-size: 0.55rem;
	opacity: 0;
	transform: translateX(-4px);
	transition:
		opacity 0.2s ease,
		transform 0.2s ease;
}

.category-row:hover .category-arrow,
.category-row.active .category-arrow {
	opacity: 0.6;
	transform: translateX(0);
}

.status-head {
	display: flex;
	align-items: center;
	gap: 0.75rem;
	margin-bottom: 1rem;
}

.status-list {
	display: flex;
	flex-direction: column;
	gap: 0.5rem;
	padding: 0.8rem 0;
	margin-bottom: 0.2rem;
	border-top: 1px solid var(--news-border);
	border-bottom: 1px solid var(--news-border);
}

.status-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 1rem;
	color: var(--news-muted);
	font-size: 0.78rem;
}

.status-ok {
	display: inline-flex;
	align-items: center;
	gap: 0.35rem;
	color: #8cf0b4;
	font-size: 0.7rem;
	font-weight: 600;
}

.status-ok::before {
	content: '';
	width: 5px;
	height: 5px;
	border-radius: 50%;
	background: var(--news-green);
}

/* ── Category colors ──────────────────────────────────────────────────────── */
.cat-feature {
	--art-accent: #4f8cff;
	--cat-color: #9bbcff;
	--cat-soft: rgba(79, 140, 255, 0.13);
	--cat-border: rgba(79, 140, 255, 0.32);
}

.cat-improvement {
	--art-accent: #38bdf8;
	--cat-color: #8bd6ff;
	--cat-soft: rgba(56, 189, 248, 0.12);
	--cat-border: rgba(56, 189, 248, 0.3);
}

.cat-fix {
	--art-accent: #f5b33b;
	--cat-color: #ffd071;
	--cat-soft: rgba(245, 179, 59, 0.12);
	--cat-border: rgba(245, 179, 59, 0.3);
}

.cat-maintenance {
	--art-accent: #43d17c;
	--cat-color: #8cf0b4;
	--cat-soft: rgba(67, 209, 124, 0.12);
	--cat-border: rgba(67, 209, 124, 0.3);
}

.category-indicator.cat-feature {
	--cat-color: #9bbcff;
}

.category-indicator.cat-improvement {
	--cat-color: #8bd6ff;
}

.category-indicator.cat-fix {
	--cat-color: #ffd071;
}

.category-indicator.cat-maintenance {
	--cat-color: #8cf0b4;
}

.category-indicator.all {
	background: rgba(255, 255, 255, 0.45);
	box-shadow: none;
}

/* ── Article modal ────────────────────────────────────────────────────────── */
.news-modal {
	position: fixed;
	inset: 0;
	z-index: 2000;
	display: flex;
	align-items: flex-start;
	justify-content: center;
	padding: 5vh 1rem 3rem;
	overflow-y: auto;
	overscroll-behavior: contain;
	background: rgba(4, 4, 9, 0.78);
	backdrop-filter: blur(10px);
	color: var(--news-text);
	font-family: 'DM Sans', var(--bs-body-font-family);
}

.news-modal-dialog {
	width: 100%;
	max-width: 760px;
	overflow: hidden;
	border: 1px solid var(--news-border-strong);
	border-radius: 24px;
	background: #101018;
	box-shadow: 0 40px 120px rgba(0, 0, 0, 0.65);
	outline: none;
}

.modal-banner {
	position: relative;
	overflow: hidden;
	height: 190px;
	background:
		radial-gradient(ellipse at 82% 20%, color-mix(in srgb, var(--art-accent) 52%, transparent) 0%, transparent 56%),
		linear-gradient(135deg, #1c1c29 0%, #0d0d14 100%);
}

.modal-banner-top {
	position: absolute;
	top: 1.1rem;
	left: 1.3rem;
	right: 1.1rem;
	z-index: 2;
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 1rem;
}

.modal-brand {
	color: rgba(255, 255, 255, 0.6);
	font-size: 0.67rem;
	font-weight: 700;
	letter-spacing: 0.16em;
	text-transform: uppercase;
}

.modal-close {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 34px;
	height: 34px;
	border: 1px solid rgba(255, 255, 255, 0.16);
	border-radius: 50%;
	background: rgba(0, 0, 0, 0.28);
	backdrop-filter: blur(8px);
	color: #fff;
	font-size: 0.8rem;
	cursor: pointer;
	transition:
		background 0.2s ease,
		transform 0.2s ease;
}

.modal-close:hover,
.modal-close:focus-visible {
	background: rgba(255, 255, 255, 0.14);
	transform: scale(1.06);
	outline: none;
}

.modal-version {
	position: absolute;
	left: 1.3rem;
	bottom: 1.1rem;
	font-family: 'Bebas Neue', sans-serif;
	font-size: 3.6rem;
	line-height: 0.85;
	letter-spacing: 0.02em;
	color: #fff;
}

.modal-version-label {
	position: absolute;
	left: 1.3rem;
	bottom: 1.3rem;
	color: rgba(255, 255, 255, 0.72);
	font-size: 0.68rem;
	font-weight: 700;
	letter-spacing: 0.16em;
	text-transform: uppercase;
}

.modal-banner-icon {
	position: absolute;
	right: 2rem;
	top: 50%;
	transform: translateY(-50%) rotate(-8deg);
	font-size: 6rem;
	color: var(--art-accent);
	opacity: 0.18;
}

.modal-body {
	padding: 1.6rem 1.8rem 1.8rem;
}

.modal-title {
	margin: 0 0 0.65rem;
	font-size: clamp(1.65rem, 3vw, 2.05rem);
	font-weight: 700;
	line-height: 1.15;
	letter-spacing: -0.025em;
}

.modal-lede {
	margin: 0 0 1.2rem;
	color: var(--news-muted);
	font-size: 1rem;
	line-height: 1.65;
}

.modal-author {
	display: flex;
	align-items: center;
	gap: 0.65rem;
}

.modal-author strong,
.modal-author small {
	display: block;
	line-height: 1.25;
}

.modal-author strong {
	font-size: 0.8rem;
	font-weight: 600;
}

.modal-author small {
	color: var(--news-muted);
	font-size: 0.69rem;
}

.modal-rule {
	margin: 1.5rem 0;
	border-color: var(--news-border);
	opacity: 1;
}

.modal-paragraph {
	margin: 0 0 1rem;
	color: rgba(237, 237, 245, 0.78);
	font-size: 0.94rem;
	line-height: 1.75;
}

.highlight-box {
	margin-top: 1.5rem;
	padding: 1.1rem 1.2rem;
	border: 1px solid var(--news-border);
	border-radius: 14px;
	background: rgba(255, 255, 255, 0.028);
}

.highlight-title {
	margin: 0 0 0.7rem;
	color: var(--news-text);
	font-size: 0.68rem;
	font-weight: 700;
	letter-spacing: 0.14em;
	text-transform: uppercase;
}

.highlight-box ul {
	display: flex;
	flex-direction: column;
	gap: 0.55rem;
	margin: 0;
	padding: 0;
	list-style: none;
}

.highlight-box li {
	display: flex;
	align-items: flex-start;
	gap: 0.55rem;
	color: var(--news-muted);
	font-size: 0.84rem;
	line-height: 1.5;
}

.highlight-box li svg {
	margin-top: 0.18rem;
	color: var(--news-green);
	font-size: 0.76rem;
	flex-shrink: 0;
}

.modal-footer {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 1rem;
	margin-top: 1.6rem;
	padding-top: 1.4rem;
	border-top: 1px solid var(--news-border);
	color: var(--news-muted);
	font-size: 0.8rem;
}

/* ── Modal transition ─────────────────────────────────────────────────────── */
.news-modal-enter-active,
.news-modal-leave-active {
	transition: opacity 0.25s ease;
}

.news-modal-enter-active .news-modal-dialog,
.news-modal-leave-active .news-modal-dialog {
	transition:
		transform 0.28s cubic-bezier(0.22, 1, 0.36, 1),
		opacity 0.25s ease;
}

.news-modal-enter-from,
.news-modal-leave-to {
	opacity: 0;
}

.news-modal-enter-from .news-modal-dialog,
.news-modal-leave-to .news-modal-dialog {
	opacity: 0;
	transform: translateY(24px) scale(0.985);
}

/* ── Responsive ───────────────────────────────────────────────────────────── */
@media (max-width: 991.98px) {
	.news-title {
		max-width: 14ch;
	}

	.updates-toolbar {
		align-items: flex-start;
		flex-direction: column;
		gap: 1rem;
	}

	.filter-pills {
		width: 100%;
		justify-content: flex-start;
		flex-wrap: nowrap;
		overflow-x: auto;
		padding-bottom: 0.3rem;
		scrollbar-width: none;
	}

	.filter-pills::-webkit-scrollbar {
		display: none;
	}
}

@media (max-width: 767.98px) {
	.featured-art {
		height: 230px;
	}

	.art-icon {
		right: 1.4rem;
		font-size: 6.5rem;
	}

	.news-modal {
		padding: 2vh 0.75rem 2rem;
	}

	.modal-body {
		padding: 1.4rem;
	}
}

@media (max-width: 575.98px) {
	.news-hero {
		padding-top: 2.75rem;
	}

	.news-title {
		font-size: clamp(2.7rem, 13.5vw, 3.4rem);
	}

	.featured-art {
		height: 200px;
	}

	.art-kicker {
		display: none;
	}

	.art-date {
		display: none;
	}

	.art-version {
		left: 1.1rem;
		bottom: 1.2rem;
	}

	.latest-badge {
		top: 1.1rem;
		left: 1.1rem;
		right: auto;
		bottom: auto;
	}

	.featured-body {
		padding: 1.2rem;
	}

	.featured-footer,
	.modal-footer {
		align-items: flex-start;
		flex-direction: column;
	}

	.update-row {
		gap: 0.9rem;
		padding: 1.05rem;
	}

	.update-date {
		width: 44px;
		min-width: 44px;
		padding-right: 0.7rem;
	}

	.update-day {
		font-size: 1.65rem;
	}

	.update-readtime {
		display: none;
	}

	.update-footer .read-link {
		display: none;
	}

	.news-modal-dialog {
		border-radius: 18px;
	}

	.modal-banner {
		height: 160px;
	}

	.modal-version {
		font-size: 2.9rem;
	}

	.modal-banner-icon {
		font-size: 5rem;
	}
}

@media (prefers-reduced-motion: reduce) {
	.news-page *,
	.news-page *::before,
	.news-page *::after,
	.news-modal *,
	.news-modal *::before,
	.news-modal *::after {
		scroll-behavior: auto !important;
		animation-duration: 0.01ms !important;
		animation-iteration-count: 1 !important;
		transition-duration: 0.01ms !important;
	}
}
</style>
