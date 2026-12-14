<template>
	<div>
		<div v-if="!inSyncRoom">
			<!-- <ShareModal /> -->
			<rmvc-modal :switchTo :skip />
		</div>
		<div style="margin-top: 0.5%" class="video-container paused" data-volume-level="high">
			<img class="thumbnail-img" />
			<div v-if="videoTitle && settings.showVideoTitleContainer.value" class="video-title-container">
				<p>{{ videoTitle }}</p>
			</div>

			<font-awesome-icon class="skip skip-left" size="2xl" icon="fa-solid fa-backward" />
			<div class="middle-play">
				<button type="button" @click="togglePlay()">
					<font-awesome-icon v-if="!videoData.isPlaying" size="4x" icon="fa-solid fa-play" />
					<font-awesome-icon v-else size="4x" icon="fa-solid fa-pause" />
				</button>
			</div>
			<font-awesome-icon class="skip skip-right" size="2xl" icon="fa-solid fa-forward" />

			<div :class="{ 'btn-intro-skip-container': true, enabled: isInterceptingWithIntro || isInterceptingWithOutro }">
				<button type="button" @click="skipSegment" class="btn btn-light">
					Skip {{ isInterceptingWithIntro ? 'Intro' : 'Outro' }} <font-awesome-icon size="lg" icon="fa-solid fa-forward" />
				</button>
			</div>

			<div v-show="!dataLoading" class="video-controls-container">
				<div class="timeline-container" ref="timelineContainerRef">
					<div class="timeline">
						<div
							v-for="segment in segmentData"
							class="timeline-intro-skip"
							:style="{
								'--intro-skip-start': segment.startms / videoData.duration,
								'--intro-skip-end': segment.endms / videoData.duration,
							}"
						></div>

						<template v-if="videoData.buffered">
							<div
								v-for="i in videoData.buffered.length"
								v-show="Math.round(Math.abs(videoData.buffered.start(i - 1) - videoData.buffered.end(i - 1))) > 10"
								class="timeline-buffer"
								:style="{
									'--buffer-start': videoData.buffered.start(i - 1) / videoData.duration,
									'--buffer-end': videoData.buffered.end(i - 1) / videoData.duration,
								}"
							></div>
						</template>

						<img class="preview-img" />
						<div class="thumb-indicator"></div>
						<p class="time-info-timeline-indicator">55:55</p>
					</div>
				</div>

				<div class="controls">
					<button title="Toggle Video State" class="play-pause-btn">
						<svg class="play-icon" viewBox="0 0 24 24">
							<path fill="currentColor" d="M8,5.14V19.14L19,12.14L8,5.14Z" />
						</svg>
						<svg class="pause-icon" viewBox="0 0 24 24">
							<path fill="currentColor" d="M14,19H18V5H14M6,19H10V5H6V19Z" />
						</svg>
					</button>
					<div class="volume-container">
						<button class="mute-btn">
							<svg class="volume-high-icon" viewBox="0 0 24 24">
								<path
									fill="currentColor"
									d="M14,3.23V5.29C16.89,6.15 19,8.83 19,12C19,15.17 16.89,17.84 14,18.7V20.77C18,19.86 21,16.28 21,12C21,7.72 18,4.14 14,3.23M16.5,12C16.5,10.23 15.5,8.71 14,7.97V16C15.5,15.29 16.5,13.76 16.5,12M3,9V15H7L12,20V4L7,9H3Z"
								/>
							</svg>
							<svg class="volume-low-icon" viewBox="0 0 24 24">
								<path fill="currentColor" d="M5,9V15H9L14,20V4L9,9M18.5,12C18.5,10.23 17.5,8.71 16,7.97V16C17.5,15.29 18.5,13.76 18.5,12Z" />
							</svg>
							<svg class="volume-muted-icon" viewBox="0 0 24 24">
								<path
									fill="currentColor"
									d="M12,4L9.91,6.09L12,8.18M4.27,3L3,4.27L7.73,9H3V15H7L12,20V13.27L16.25,17.53C15.58,18.04 14.83,18.46 14,18.7V20.77C15.38,20.45 16.63,19.82 17.68,18.96L19.73,21L21,19.73L12,10.73M19,12C19,12.94 18.8,13.82 18.46,14.64L19.97,16.15C20.62,14.91 21,13.5 21,12C21,7.72 18,4.14 14,3.23V5.29C16.89,6.15 19,8.83 19,12M16.5,12C16.5,10.23 15.5,8.71 14,7.97V10.18L16.45,12.63C16.5,12.43 16.5,12.21 16.5,12Z"
								/>
							</svg>
						</button>
						<input class="volume-slider" type="range" min="0" max="1" step="any" value="1" />
					</div>
					<div class="duration-container">
						<div class="current-time">0:00</div>
						/
						<div class="total-time"></div>
					</div>
					<button v-if="!inSyncRoom && screenWidth >= 470" title="RMVC Controls" data-bs-toggle="modal" data-bs-target="#rmvcModal">
						<font-awesome-icon icon="fa-solid fa-network-wired" />
					</button>
					<!-- <button v-if="!inSyncRoom" title="Share Video" data-bs-toggle="modal" data-bs-target="#shareModal">
						<font-awesome-icon icon="fa-solid fa-share" size="lg" />
					</button> -->
					<button v-if="screenWidth >= 480" title="Previous Episode" @click="switchTo(-1)">
						<svg width="20" height="18" viewBox="0 0 20 18" fill="none" xmlns="http://www.w3.org/2000/svg">
							<path
								fill-rule="evenodd"
								clip-rule="evenodd"
								d="M0 18H2L2 0H0L0 18ZM17.7139 17.3827C18.7133 17.9977 20 17.2787 20 16.1052L20 1.8948C20 0.7213 18.7133 0.00230002 17.7139 0.6173L6.1679 7.7225C5.2161 8.3082 5.2161 9.6918 6.1679 10.2775L17.7139 17.3827ZM18 2.7896V15.2104L7.908 9L18 2.7896Z"
								fill="currentColor"
							/>
						</svg>
					</button>
					<button title="Next Episode" @click="switchTo(1)">
						<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
							<path
								fill-rule="evenodd"
								clip-rule="evenodd"
								d="M22 3H20V21H22V3ZM4.28615 3.61729C3.28674 3.00228 2 3.7213 2 4.89478V19.1052C2 20.2787 3.28674 20.9977 4.28615 20.3827L15.8321 13.2775C16.7839 12.6918 16.7839 11.3082 15.8321 10.7225L4.28615 3.61729ZM4 18.2104V5.78956L14.092 12L4 18.2104Z"
								fill="currentColor"
							></path>
						</svg>
					</button>
					<button v-if="screenWidth >= 380" title="Toggle Video Speed" class="speed-btn wide-btn">1x</button>
					<button title="Toggle Mini Player" class="mini-player-btn">
						<svg viewBox="0 0 24 24">
							<path
								fill="currentColor"
								d="M21 3H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H3V5h18v14zm-10-7h9v6h-9z"
							/>
						</svg>
					</button>
					<button v-if="screenWidth >= 450" title="Toggle Theatre Player" class="theater-btn">
						<svg class="tall" viewBox="0 0 24 24">
							<path fill="currentColor" d="M19 6H5c-1.1 0-2 .9-2 2v8c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 10H5V8h14v8z" />
						</svg>
						<svg class="wide" viewBox="0 0 24 24">
							<path fill="currentColor" d="M19 7H5c-1.1 0-2 .9-2 2v6c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V9c0-1.1-.9-2-2-2zm0 8H5V9h14v6z" />
						</svg>
					</button>
					<button title="Toggle Fullscreen Player" class="full-screen-btn">
						<svg class="open" viewBox="0 0 24 24">
							<path fill="currentColor" d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z" />
						</svg>
						<svg class="close" viewBox="0 0 24 24">
							<path fill="currentColor" d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z" />
						</svg>
					</button>
				</div>
			</div>

			<div v-if="videoLoading" class="video-spinner-container">
				<div class="spinner-border text-light video-spinner" role="status">
					<span class="visually-hidden">Loading...</span>
				</div>
			</div>

			<div v-if="errorMsg" class="video-error-container">
				<font-awesome-icon icon="fa-solid fa-triangle-exclamation" style="color: #ff4d4f; font-size: xx-large" />
				<p class="video-error-title">{{ errorMsg }}</p>
				<p class="video-error-desc">{{ videoErrorDesc }}</p>
				<button type="button" class="btn btn-outline-light video-error-retry-btn" @click="videoErrorRetry?.()">Retry</button>
			</div>

			<pre v-if="useDeveloperMode()" class="internal-video-devinfos">
	VideoLoading: {{ videoLoading }}
	ReadyState: {{ videoData.readyState }}
	CurrentTime: {{ videoData.currentTime }}ms
	Duration: {{ videoData.duration }}ms
	Progress: {{ videoData.duration - videoData.currentTime }}ms
	Volume: {{ videoData.volume }}
	Quality: T{{ videoData.quality?.totalVideoFrames }} / D{{ videoData.quality?.droppedVideoFrames }} / C{{
		videoData.quality?.corruptedVideoFrames }}
	IntroData: {{ JSON.stringify(segmentData) }}
	AlreadySkipped: {{ JSON.stringify(alreadySkipped) }}
	Buffers:
	{{ videoData.bufferedPercentage }}% / 100%
	<div v-if="videoData.buffered" class="internal-video-devinfos-child">
		<span v-for="i in videoData.buffered.length">
			{{ videoData.buffered.start(i - 1) }}ms - {{ videoData.buffered.end(i - 1) }}ms = {{
				Math.round(Math.abs(videoData.buffered.start(i - 1) - videoData.buffered.end(i - 1))) }}ms
		</span>
	</div>
	Seekable:
	<div v-if="videoData.seekable" class="internal-video-devinfos-child">
		<span v-for="i in videoData.seekable?.length">
			{{ videoData.seekable.start(i - 1) }}ms - {{ videoData.seekable.end(i - 1) }}ms = {{
				Math.round(Math.abs(videoData.seekable.start(i - 1) - videoData.seekable.end(i - 1))) }}ms
		</span>
	</div>
</pre>

			<video ref="videoRef" preload="auto" oncontextmenu="return false;" playsinline :src="videoSrc"></video>
		</div>
	</div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, reactive } from 'vue';
import { throttle } from '@cinefinn/utilities/index';
import RmvcModal from './RmvcModal.vue';
import type { DetailedEpisode, DetailedMovie } from '@cinefinn/types';
// import ShareModal from '@/components/Watch/ShareModal.vue';
// import RmvcModal from '@/components/Watch/RmvcModal.vue';

interface Segment {
	type: 'intro' | 'outro';
	startms: number;
	endms: number;
}

interface VideoQuality {
	creationTime: number;
	totalVideoFrames: number;
	droppedVideoFrames: number;
	corruptedVideoFrames: number;
}

interface VideoData {
	readyState: number;
	isPlaying: boolean;
	currentTime: number;
	duration: number;
	volume: number;
	quality: VideoQuality;
	buffered: TimeRanges | null;
	bufferedPercentage: string;
	seekable: TimeRanges | null;
}

// Props
interface Props {
	videoSrc: string;
	/** `autoplay` resolves the ended-video state (auto-advance must KEEP playing) */
	switchTo: (vel: number, autoplay?: boolean) => void;
	sendVideoTimeUpdate: (time: number) => void;
	inSyncRoom?: boolean;
	canPlay?: boolean;
	events?: Record<string, (...args: any[]) => void>;
}

const props = withDefaults(defineProps<Props>(), {
	videoSrc: '',
	inSyncRoom: false,
	canPlay: true,
	events: () => ({}),
});

// Stores
const authStore = useAuthStore();
const indexStore = useIndexStore();
const settings = computed(() => authStore.user.settings);

// Refs
const videoRef = ref<HTMLVideoElement>();
const timelineContainerRef = ref<HTMLDivElement>();

// State
const videoLoading = ref(false);
const dataLoading = ref(false);
// SSR-safe default. A ClientOnly wrapper still avoids hydration mismatch;
// this also keeps the component usable if it is rendered on the server.
const screenWidth = ref(0);
const segmentData = ref<Segment[]>([]);
const alreadySkipped = ref<string[]>([]);

// Track the pending restore listener of a failed-load retry so it can be
// removed when the source changes or the component unmounts — otherwise every
// retry leaves an untracked closure that late-fires on an unrelated
// 'loadeddata' event and stomps the position of the NEXT episode.
let pendingRestore: { video: HTMLVideoElement; handler: EventListener } | null = null;
const cancelPendingRestore = () => {
	if (!pendingRestore) return;
	try {
		pendingRestore.video.removeEventListener('loadeddata', pendingRestore.handler);
	} catch {}
	pendingRestore = null;
};

// A remote sync trigger may arrive before the media has metadata. Assigning
// currentTime in HAVE_NOTHING throws, so defer the action once and cancel it
// if the source changes or the player unmounts first.
let pendingSyncTrigger: { video: HTMLVideoElement; handler: EventListener } | null = null;
const cancelPendingSyncTrigger = () => {
	if (!pendingSyncTrigger) return;
	try {
		pendingSyncTrigger.video.removeEventListener('loadedmetadata', pendingSyncTrigger.handler);
	} catch {}
	pendingSyncTrigger = null;
};
const runWhenMetadataReady = (video: HTMLVideoElement, run: () => void) => {
	cancelPendingSyncTrigger();
	if (video.readyState >= 1) {
		run();
		return;
	}
	const handler: EventListener = () => {
		pendingSyncTrigger = null;
		run();
	};
	video.addEventListener('loadedmetadata', handler, { once: true });
	pendingSyncTrigger = { video, handler };
	// The event may have fired between the readyState check and listener add.
	if (video.readyState >= 1) {
		cancelPendingSyncTrigger();
		run();
	}
};

// Error UI — kept at setup top level so the template can access them
const errorMsg = ref('');
const videoErrorDesc = ref('');
const videoErrorRetry = ref<null | (() => void)>(null);

const clearVideoError = () => {
	errorMsg.value = '';
	videoErrorDesc.value = '';
	videoErrorRetry.value = null;
};

const videoTitle = computed(() => {
	const entity = indexStore.selectedEntity;
	if (entity == null) return '';
	if (entity.UUID.startsWith('MO-')) {
		return (entity as DetailedMovie).primaryName;
	}
	const episode = entity as DetailedEpisode;
	const prettySeasonIndex = String(episode.season_IDX).padStart(2, '0');
	const prettyEpisodeIndex = String(episode.episode_IDX).padStart(2, '0');
	return `${indexStore.detailedSerie?.title} - ${prettySeasonIndex}x${prettyEpisodeIndex}`;
});

const videoData = reactive<VideoData>({
	readyState: 0,
	isPlaying: false,
	currentTime: 0,
	duration: 0,
	volume: 0,
	quality: { creationTime: 0, totalVideoFrames: 0, droppedVideoFrames: 0, corruptedVideoFrames: 0 },
	buffered: null,
	bufferedPercentage: '0',
	seekable: null,
});

// Computed
const isInterceptingWithIntro = computed(() => {
	const introSegment = segmentData.value.find((x) => x.type === 'intro');
	return !!(introSegment && videoData.currentTime >= introSegment.startms && videoData.currentTime <= introSegment.endms);
});

const isInterceptingWithOutro = computed(() => {
	const outroSegment = segmentData.value.find((x) => x.type === 'outro');
	return !!(outroSegment && videoData.currentTime >= outroSegment.startms && videoData.currentTime <= outroSegment.endms);
});

// Methods
const formatDuration = (time: number): string => {
	const seconds = Math.floor(time % 60);
	const minutes = Math.floor(time / 60) % 60;
	const hours = Math.floor(time / 3600);
	const formatter = new Intl.NumberFormat(undefined, { minimumIntegerDigits: 2 });

	if (hours === 0) {
		return `${minutes}:${formatter.format(seconds)}`;
	}
	return `${hours}:${formatter.format(minutes)}:${formatter.format(seconds)}`;
};

const updateVueVideoData = () => {
	if (!videoRef.value) return;
	let creationTime = 0,
		totalVideoFrames = 0,
		droppedVideoFrames = 0,
		corruptedVideoFrames = 0;
	try {
		const q = videoRef.value.getVideoPlaybackQuality();
		creationTime = q.creationTime;
		totalVideoFrames = q.totalVideoFrames;
		droppedVideoFrames = q.droppedVideoFrames;
		corruptedVideoFrames = q.corruptedVideoFrames;
	} catch (err) {
		// some browsers may not support getVideoPlaybackQuality
	}

	let bufferedTime = 0;
	try {
		for (let i = 0; i < videoRef.value.buffered.length; i++) {
			try {
				bufferedTime += videoRef.value.buffered.end(i) - videoRef.value.buffered.start(i);
			} catch {}
		}
	} catch {}

	const bufferedPercentage = videoRef.value.duration ? ((bufferedTime / videoRef.value.duration) * 100).toFixed(2) : '0';

	videoLoading.value = videoRef.value.readyState < 1;

	videoData.isPlaying = !videoRef.value.paused;
	videoData.readyState = videoRef.value.readyState;
	videoData.currentTime = videoRef.value.currentTime;
	videoData.duration = videoRef.value.duration || 0;
	videoData.volume = videoRef.value.volume;
	videoData.quality = { creationTime, totalVideoFrames, droppedVideoFrames, corruptedVideoFrames };
	videoData.buffered = videoRef.value.buffered;
	videoData.bufferedPercentage = bufferedPercentage;
	videoData.seekable = videoRef.value.seekable;
};

const generatePreviewImageURL = (previewImgNumber: number): string => {
	if (indexStore.detailedSerie == undefined || indexStore.selectedEntity == undefined || indexStore.selectedWatchableEntity == undefined) return '';

	const SERIES_BASE = `${useAPIURL()}/images/${indexStore.detailedSerie.UUID}`;
	return `${SERIES_BASE}/previewImages/${indexStore.selectedEntity.UUID}/${indexStore.selectedWatchableEntity.UUID}/preview${previewImgNumber}.jpg`;
};

const skipSegment = () => {
	if (isInterceptingWithIntro.value) {
		const segmentEndMs = segmentData.value.find((x) => x.type === 'intro')?.endms;
		if (segmentEndMs) skip(segmentEndMs + 2, true);
	}
	if (isInterceptingWithOutro.value) {
		const segmentEndMs = segmentData.value.find((x) => x.type === 'outro')?.endms;
		if (segmentEndMs) skip(segmentEndMs + 2, true);
	}
};

type ListenerRecord = {
	target: EventTarget;
	type: string;
	handler: EventListener; // store as EventListener for removeEventListener
	options?: boolean | AddEventListenerOptions | undefined;
};

// Keep internal storage simple
const _addedListeners: ListenerRecord[] = [];

/**
 * Generic addListener functions that helps with adding DOM event listeners
 * and removes them when the component is unmounted. This is a convenience
 * wrapper around the standard DOM APIs.
 */
function addListener<T extends Event = Event>(
	target: EventTarget,
	type: string,
	handler: (ev: T) => any,
	options?: boolean | AddEventListenerOptions,
) {
	const h = handler as unknown as EventListener;
	target.addEventListener(type, h, options);
	_addedListeners.push({ target, type, handler: h, options });
}

function removeAllListeners() {
	for (const rec of _addedListeners) {
		try {
			rec.target.removeEventListener(rec.type, rec.handler, rec.options);
		} catch (err) {
			// Can this happen? If so, ignore removal errors
		}
	}
	_addedListeners.length = 0;
}

// These will be set during initialization
let skip: (duration: number, set?: boolean, server?: boolean) => void = () => {};
let skipPercent: (percent: number) => void = () => {};
let togglePlay: () => void = () => {};
let cleanup: () => void = () => {};

const handleResize = () => {
	screenWidth.value = window.innerWidth;
};

// Initialize video controls and handlers
const initializeVideoControls = () => {
	if (!videoRef.value) return;

	const video = videoRef.value;
	const videoContainer = document.querySelector('.video-container') as HTMLDivElement;
	const timelineContainer = timelineContainerRef.value;

	if (!videoContainer || !timelineContainer) return;

	let isScrubbing = false;
	let wasPaused = false;
	let lastClientX = 0;

	const playPauseBtn = document.querySelector('.play-pause-btn') as HTMLButtonElement;
	const muteBtn = document.querySelector('.mute-btn') as HTMLButtonElement;
	const volumeSlider = document.querySelector('.volume-slider') as HTMLInputElement;
	const speedBtn = document.querySelector('.speed-btn') as HTMLButtonElement;
	const theaterBtn = document.querySelector('.theater-btn') as HTMLButtonElement;
	const fullScreenBtn = document.querySelector('.full-screen-btn') as HTMLButtonElement;
	const miniPlayerBtn = document.querySelector('.mini-player-btn') as HTMLButtonElement;
	const currentTimeElem = document.querySelector('.current-time') as HTMLDivElement;
	const totalTimeElem = document.querySelector('.total-time') as HTMLDivElement;
	const previewImg = document.querySelector('.preview-img') as HTMLImageElement;
	const thumbnailImg = document.querySelector('.thumbnail-img') as HTMLImageElement;
	const skipLeft = document.querySelector('.skip-left') as HTMLButtonElement;
	const skipRight = document.querySelector('.skip-right') as HTMLButtonElement;

	let previousSkipAnimationTimeout: NodeJS.Timeout;
	// Skip function
	skip = (duration: number, set = false, server = false) => {
		umTrackEvent('video_skip', { duration, server });
		if (!props.canPlay && !server) return;
		if (props.events?.skip && !server) {
			props.events.skip(set ? duration : video.currentTime + duration);
		}

		const animationDuration = 400;
		const doIconAnimation = Math.abs(duration) > 1 || duration === 0;
		let pref = '';
		let sel = skipRight;

		if ((!set && duration >= 0) || duration > video.currentTime) {
			sel = skipRight;
		} else {
			pref = '-';
			sel = skipLeft;
		}

		if (doIconAnimation) {
			videoContainer.classList.add('skipping');
			sel?.animate([{ transform: 'translateX(0px)', opacity: '1' }, { transform: `translateX(${pref}60px)` }], {
				duration: animationDuration,
				iterations: 1,
			});
		}

		video.currentTime = set ? duration : video.currentTime + duration;

		if (doIconAnimation) {
			if (previousSkipAnimationTimeout) {
				clearTimeout(previousSkipAnimationTimeout);
			}
			previousSkipAnimationTimeout = setTimeout(() => {
				videoContainer.classList.remove('skipping');
			}, animationDuration - 100);
		}
	};

	skipPercent = (percent: number) => {
		umTrackEvent('video_skip_percent', { percent });
		percent = percent * 10;
		const duration = (video.duration / 100) * percent;
		skip(duration, true);
	};

	togglePlay = () => {
		if (!props.canPlay) return;
		umTrackEvent('video_toggle_play', { paused: video.paused });
		video.paused ? video.play() : video.pause();
		updateVueVideoData();
	};

	// Timeline / preview helpers (use clientX)
	const getPercentFromClientX = (clientX: number) => {
		if (!timelineContainer) return 0;
		const rect = timelineContainer.getBoundingClientRect();
		const clamped = Math.min(Math.max(0, clientX - rect.left), rect.width);
		const percent = rect.width === 0 ? 0 : clamped / rect.width;
		return percent;
	};

	const handleTimelineHover = (clientX: number) => {
		if (!timelineContainer) return;
		const percent = getPercentFromClientX(clientX);
		const previewTime = percent * video.duration || 0;

		const timeIndicator = document.querySelector('.time-info-timeline-indicator') as HTMLDivElement;
		if (timeIndicator) timeIndicator.innerText = formatDuration(previewTime);

		const previewImgNumber = Math.max(1, Math.floor(previewTime / 10));
		const previewImgSrc = generatePreviewImageURL(previewImgNumber);
		if (previewImg) previewImg.src = previewImgSrc;

		timelineContainer.style.setProperty('--preview-position', String(percent));

		if (isScrubbing) {
			if (thumbnailImg) thumbnailImg.src = previewImgSrc;
			timelineContainer.style.setProperty('--progress-position', String(percent));
		}
	};

	const startScrub = (clientX: number) => {
		if (!props.canPlay) return;
		isScrubbing = true;
		lastClientX = clientX;
		videoContainer.classList.add('scrubbing');
		wasPaused = video.paused;
		video.pause();
		handleTimelineHover(clientX);
	};

	const moveScrub = (clientX: number) => {
		if (!isScrubbing) {
			handleTimelineHover(clientX);
			return;
		}
		lastClientX = clientX;
		handleTimelineHover(clientX);
	};

	const endScrub = async (clientX: number) => {
		if (!isScrubbing) return;
		isScrubbing = false;
		videoContainer.classList.remove('scrubbing');

		const percent = getPercentFromClientX(clientX);
		if (props.events?.skipTimeline) {
			props.events.skipTimeline(percent * video.duration);
		}

		const newTime = percent * video.duration;
		// apply the seek
		video.currentTime = newTime;
		// resume only if it was playing before scrub started
		if (!wasPaused) {
			try {
				await video.play();
			} catch (err) {
				// ignore play errors (autoplay policies etc.)
			}
		}
		// update visuals
		handleTimelineHover(clientX);
	};

	// Hover timeout handling
	let hoverTimeoutId: number | undefined;
	const resetHoverTimeout = () => {
		if (hoverTimeoutId) clearTimeout(hoverTimeoutId);
		hoverTimeoutId = window.setTimeout(() => {
			videoContainer.classList.remove('hovered');
			videoContainer.style.cursor = 'none';
		}, 5000);
		videoContainer.classList.add('hovered');
	};

	// Keyboard controls
	const handleKeyDown = (e: KeyboardEvent) => {
		const activeEl = document.activeElement as (HTMLElement & { isContentEditable?: boolean }) | null;
		const tagName = (activeEl?.tagName ?? '').toLowerCase();
		// Only swallow keys when a text-input-ish element has focus
		if (tagName === 'input' || tagName === 'textarea' || tagName === 'select' || activeEl?.isContentEditable) return;

		switch (e.key.toLowerCase()) {
			case ' ':
			case 'k':
			case '*':
				if (tagName === 'button' && e.key === ' ') return;
				togglePlay();
				break;
			case 'f':
				toggleFullScreen();
				break;
			case 't':
				toggleTheater();
				break;
			case 'i':
				toggleMiniPlayer();
				break;
			case 'm':
				toggleMute();
				break;
			case 'arrowleft':
			case 'j':
				skip(-5);
				break;
			case 'arrowright':
			case 'l':
				skip(5);
				break;
			case '.':
				skip(0.333333333);
				break;
			case ',':
				skip(-0.333333333);
				break;
			case 'arrowup':
				e.preventDefault();
				video.volume = Math.min(1, video.volume + 0.1);
				break;
			case 'arrowdown':
				e.preventDefault();
				video.volume = Math.max(0, video.volume - 0.1);
				break;
			case 'n':
			case '+':
				props.switchTo(1);
				break;
			case 'p':
			case '-':
				props.switchTo(-1);
				break;
			case '0':
			case '1':
			case '2':
			case '3':
			case '4':
			case '5':
			case '6':
			case '7':
			case '8':
			case '9':
				skipPercent(Number(e.key));
				break;
		}
	};

	const toggleTheater = () => {
		videoContainer.classList.toggle('theater');
		umTrackEvent('video_toggle_theater', { theater: videoContainer.classList.contains('theater') });
	};

	const toggleFullScreen = () => {
		if (document.fullscreenElement == null) {
			if ((video as any).webkitEnterFullscreen) {
				//F IOS
				(video as any).webkitEnterFullscreen(); // Specific to iOS Safari for video elements
			} else if (videoContainer.requestFullscreen) {
				videoContainer.requestFullscreen();
			}
		} else {
			if ((video as any).webkitExitFullscreen) {
				//F IOS
				(video as any).webkitExitFullscreen(); // Specific to iOS Safari for video elements
			} else {
				document.exitFullscreen();
			}
		}
		umTrackEvent('video_toggle_fullscreen', { fullscreen: document.fullscreenElement != null });
	};

	const toggleMiniPlayer = () => {
		if (videoContainer.classList.contains('mini-player')) {
			document.exitPictureInPicture();
		} else {
			video.requestPictureInPicture().catch(() => {});
		}
		umTrackEvent('video_toggle_miniplayer', { miniplayer: videoContainer.classList.contains('mini-player') });
	};

	const toggleMute = () => {
		video.muted = !video.muted;
		umTrackEvent('video_toggle_mute', { muted: video.muted });
	};

	const changePlaybackSpeed = () => {
		let newRate = video.playbackRate + 0.25;
		if (newRate > 2) newRate = 0.25;
		video.playbackRate = newRate;
		if (speedBtn) speedBtn.textContent = `${newRate}x`;
		umTrackEvent('video_change_playback_speed', { speed: newRate });
	};

	// --- Attach listeners via addListener helper for easy cleanup ---
	addListener(document, 'keydown', handleKeyDown);
	// fullscreenchange
	const onFullScreenChange = () => {
		videoContainer.classList.toggle('full-screen', !!document.fullscreenElement);
		videoContainer.scrollIntoView();
	};
	addListener(document, 'fullscreenchange', onFullScreenChange);

	// Video container hover/mouse behavior
	addListener(videoContainer, 'mouseover', resetHoverTimeout);
	addListener(videoContainer, 'mouseout', () => {
		videoContainer.classList.remove('hovered');
		videoContainer.style.cursor = '';
	});
	addListener(videoContainer, 'mousemove', () => {
		resetHoverTimeout();
		videoContainer.style.cursor = '';
	});

	// Pointer-based timeline listeners
	addListener(timelineContainer, 'pointerdown', (ev: PointerEvent) => {
		ev.preventDefault();
		(timelineContainer as HTMLElement).setPointerCapture(ev.pointerId);
		startScrub(ev.clientX);
	});
	addListener(timelineContainer, 'pointermove', (ev: PointerEvent) => {
		ev.preventDefault();
		moveScrub(ev.clientX);
	});
	addListener(timelineContainer, 'pointerup', (ev: PointerEvent) => {
		try {
			(timelineContainer as HTMLElement).releasePointerCapture(ev.pointerId);
		} catch {}
		endScrub(ev.clientX);
	});
	addListener(timelineContainer, 'pointercancel', (ev: PointerEvent) => {
		try {
			(timelineContainer as HTMLElement).releasePointerCapture(ev.pointerId);
		} catch {}
		endScrub(ev.clientX || lastClientX);
	});

	// Video event listeners (named so we can remove them)
	let stallTimeout = undefined as NodeJS.Timeout | undefined;
	const onLoadedData = () => {
		if (totalTimeElem) totalTimeElem.textContent = formatDuration(video.duration);
		dataLoading.value = false;
		console.log('Video Loaded Data');
	};
	const onLoadStart = () => {
		videoLoading.value = true;
		dataLoading.value = true;
		console.log('Video Load Start');
	};
	const onCanPlay = () => {
		updateVueVideoData();
		videoLoading.value = false;
		clearVideoError();
		console.log('Video Can Play');
		if (stallTimeout) {
			clearTimeout(stallTimeout);
			stallTimeout = undefined;
		}
	};
	const onCanPlayThrough = () => {
		videoLoading.value = false;
		console.log('Video Can Play Through');
		if (stallTimeout) {
			clearTimeout(stallTimeout);
			stallTimeout = undefined;
		}
	};
	const onSeeking = () => {
		videoLoading.value = true;
		console.log('Video Seeking');
	};
	const onSeeked = () => {
		console.log('Video Seeked');
	};
	const onStalled = async () => {
		videoLoading.value = true;
		console.log('Video Stalled');
		umTrackEvent('video_stalled');
		if (stallTimeout) {
			clearTimeout(stallTimeout);
			stallTimeout = undefined;
		}
		let previouslyPaused = video.paused;
		let previousTime = video.currentTime;
		stallTimeout = setTimeout(async () => {
			if (video.readyState !== 4) {
				console.log('Video Stalled: Reloading', {
					readyState: video.readyState,
					currentTime: video.currentTime,
					duration: video.duration,
					previouslyPaused,
					previousTime,
				});
				const time = video.currentTime;
				video.load();
				try {
					await video.play();
					if (previouslyPaused) {
						video.pause();
					}
				} catch {}
				videoLoading.value = false;
				video.currentTime = Math.max(time, previousTime, 0);
			}
		}, 10000);
	};
	const onError = () => {
		console.log('Video Error', video, video.error);
		umTrackEvent('video_error', { url: useRoute().fullPath, error: JSON.stringify(video.error) });

		/**
		 * Source: https://developer.mozilla.org/en-US/docs/Web/API/MediaError/code#media_error_code_constants
		 */
		const VIDEO_ERROR_REASONS = {
			/**MEDIA_ERR_ABORTED */
			1: 'Loading was aborted.',

			/**MEDIA_ERR_NETWORK*/
			2: 'A network error occurred — please check your connection.',

			/**MEDIA_ERR_DECODE*/
			3: 'The video could not be decoded.',

			/**MEDIA_ERR_SRC_NOT_SUPPORTED*/
			4: 'The video source is not supported or missing.',
		};

		const errorCode = video.error?.code as keyof typeof VIDEO_ERROR_REASONS | null;
		const desc = (errorCode == null ? null : VIDEO_ERROR_REASONS[errorCode]) ?? 'Unknown playback error';
		console.log('Video Error Description', errorCode, desc);

		// Without this the player would be stuck: no <video> rebuild happens
		// while the src attribute stays the same. Retry = reload the element
		// and restore the last known position.
		const retryTime = Math.max(1, video.currentTime - 15);
		const retry = () => {
			clearVideoError();
			cancelPendingRestore();
			video.load();
			const restore = () => {
				if (Number.isFinite(retryTime) && retryTime > 0) video.currentTime = retryTime;
				video.play().catch(() => {});
			};
			video.addEventListener('loadeddata', restore, { once: true });
			pendingRestore = { video, handler: restore };
		};

		videoLoading.value = false;
		errorMsg.value = 'Video could not be played';
		videoErrorDesc.value = desc;
		videoErrorRetry.value = retry;
	};
	const onWaiting = () => {
		console.log('Video Waiting');
	};
	const onSuspended = () => {
		console.log('Video Suspended');
	};
	const onProgress = () => {
		updateVueVideoData();
	};
	const onDurationChange = () => {
		updateVueVideoData();
	};

	const timeUpdateThrottle = throttle(props.sendVideoTimeUpdate, 1500);
	const onTimeUpdate = () => {
		updateVueVideoData();
		timeUpdateThrottle(video.currentTime);
		if (currentTimeElem) currentTimeElem.textContent = formatDuration(video.currentTime);

		let percent = video.currentTime / video.duration;
		percent = isNaN(percent) ? 0 : percent;
		timelineContainer.style.setProperty('--progress-position', String(percent));

		if (
			settings.value.autoSkip.value == true &&
			// Only advance when the media actually finished — a NaN/0 duration
			// (unsupported source, still loading) previously fired switchTo on
			// every timeupdate and then blindly called play().
			Number.isFinite(video.duration) &&
			video.duration > 0 &&
			video.ended
		) {
			// The captured pre-switch state is "paused" once the video ended —
			// pass the explicit autoplay intent so the NEXT episode actually
			// plays instead of sitting paused.
			props.switchTo(1, true);
		}
		if (
			(isInterceptingWithIntro && !alreadySkipped.value.find((x) => x == 'intro')) ||
			(isInterceptingWithOutro && !alreadySkipped.value.find((x) => x == 'outro'))
		) {
			if (settings.value.skipSegments.value == true) {
				const segment = segmentData.value.find((x) => x.type == (isInterceptingWithIntro ? 'intro' : 'outro'));
				if (!segment) return;
				console.log('Skipped ', segment.type.toUpperCase(), ': AutoSkip');
				alreadySkipped.value.push(segment.type);
				//Add 2 so the function does not loop itself
				skip(segment.endms + 2, true);
			}
		}
	};
	video.volume = settings.value.volume.value;
	const onVolumeChange = () => {
		if (!volumeSlider) return;
		volumeSlider.value = String(video.volume);
		let volumeLevel: string;

		if (video.muted || video.volume === 0) {
			volumeSlider.value = '0';
			volumeLevel = 'muted';
		} else if (video.volume >= 0.5) {
			volumeLevel = 'high';
		} else {
			volumeLevel = 'low';
		}

		if (video.volume !== settings.value.volume.value && video.volume !== 0) {
			settings.value.volume.value = video.volume;
			useSocket().emit('updateSettings', authStore.user.settings);
		}

		videoContainer.dataset.volumeLevel = volumeLevel;
	};
	const onPlay = () => {
		if (props.events?.playback) props.events.playback(true, video.currentTime);
		videoContainer.classList.remove('paused');
		umTrackEvent('video_play');
	};
	const onPause = () => {
		if (props.events?.playback) props.events.playback(false, video.currentTime);
		videoContainer.classList.add('paused');
		umTrackEvent('video_pause');
	};
	const onEnterPiP = () => videoContainer.classList.add('mini-player');
	const onLeavePiP = () => videoContainer.classList.remove('mini-player');

	// Attach video listeners
	addListener(video, 'loadeddata', onLoadedData);
	addListener(video, 'loadstart', onLoadStart);
	addListener(video, 'canplay', onCanPlay);
	addListener(video, 'canplaythrough', onCanPlayThrough);
	addListener(video, 'seeking', onSeeking);
	addListener(video, 'seeked', onSeeked);
	addListener(video, 'stalled', onStalled);
	addListener(video, 'error', onError);
	addListener(video, 'waiting', onWaiting);
	addListener(video, 'suspend', onSuspended);
	addListener(video, 'progress', onProgress);
	addListener(video, 'durationchange', onDurationChange);
	addListener(video, 'timeupdate', onTimeUpdate);
	addListener(video, 'volumechange', onVolumeChange);
	addListener(video, 'play', onPlay);
	addListener(video, 'pause', onPause);
	addListener(video, 'enterpictureinpicture', onEnterPiP);
	addListener(video, 'leavepictureinpicture', onLeavePiP);

	// Button listeners
	if (playPauseBtn) addListener(playPauseBtn, 'click', togglePlay);
	if (muteBtn) addListener(muteBtn, 'click', toggleMute);
	if (speedBtn) addListener(speedBtn, 'click', changePlaybackSpeed);
	if (theaterBtn) addListener(theaterBtn, 'click', toggleTheater);
	if (fullScreenBtn) addListener(fullScreenBtn, 'click', toggleFullScreen);
	if (miniPlayerBtn) addListener(miniPlayerBtn, 'click', toggleMiniPlayer);

	// Volume slider
	if (volumeSlider)
		addListener(volumeSlider, 'input', (e: Event) => {
			const target = e.target as HTMLInputElement;
			video.volume = parseFloat(target.value);
			video.muted = target.value === '0';
		});

	// Pointerdown on video for toggling playback (original behavior)
	addListener(video, 'pointerdown', (ev: PointerEvent) => {
		if (ev.pointerType === 'mouse') {
			// left click toggle play
			if (ev.button === 0) togglePlay();
		} else {
			// touch interactions - show middle play overlay briefly
			if (!videoContainer.classList.contains('paused')) {
				videoContainer.classList.add('paused');
			}
			videoContainer.classList.remove('paused');
			videoContainer.classList.add('touched');
			let touchTimeout: number | undefined;
			if (touchTimeout != null) clearTimeout(touchTimeout);
			touchTimeout = window.setTimeout(() => {
				videoContainer.classList.remove('touched');
				touchTimeout = undefined;
			}, 5000);
		}
	});

	// touch double tap skip logic preserved
	let tapedTwice = false;
	let prevDblTapTimeout: number | undefined;
	addListener(
		video,
		'touchstart',
		(event: TouchEvent) => {
			const getIntersection = (): { value: boolean; velocity: number } => {
				const { top, left, width } = video.getBoundingClientRect();
				const localX = event.touches[0]!.clientX - left;
				const middle = top === 0 && left === 0 ? window.innerWidth / 2 : width / 2;
				const max = top === 0 && left === 0 ? window.innerWidth : width;

				if (localX > 0 && localX < middle) {
					return { value: true, velocity: -5 };
				}
				if (localX > middle && localX < max) {
					return { value: true, velocity: 5 };
				}
				return { value: false, velocity: 0 };
			};

			if (!getIntersection().value) return;

			if (!tapedTwice) {
				tapedTwice = true;
				setTimeout(() => {
					tapedTwice = false;
				}, 300);
				return false;
			}

			const out = getIntersection();
			if (out.value) skip(out.velocity);

			if (prevDblTapTimeout) clearTimeout(prevDblTapTimeout);
			prevDblTapTimeout = window.setTimeout(() => {
				video.play();
			}, 301);
		},
		{ passive: true },
	);

	// Provide cleanup closure
	const cleanupFn = () => {
		// remove all listeners we added
		removeAllListeners();
		// clear hover timeout if any
		if (hoverTimeoutId) {
			clearTimeout(hoverTimeoutId);
			hoverTimeoutId = undefined;
		}
		// Clear a pending stall-reload timer — otherwise it can fire during or
		// after unmount and call play() on a detached <video>.
		if (stallTimeout) {
			clearTimeout(stallTimeout);
			stallTimeout = undefined;
		}
		// Remove a pending retry-restore listener — it must never late-fire.
		cancelPendingRestore();
		cancelPendingSyncTrigger();
	};

	// return the control functions for outside use
	return {
		skip,
		skipPercent,
		togglePlay,
		cleanup: cleanupFn,
	};
};

onMounted(async () => {
	const data = initializeVideoControls();
	if (data === undefined) return;
	skip = data.skip;
	skipPercent = data.skipPercent;
	togglePlay = data.togglePlay;
	cleanup = data.cleanup;

	handleResize();
	window.addEventListener('resize', handleResize);

	if ('mediaSession' in navigator) {
		navigator.mediaSession.setActionHandler('play', () => {
			togglePlay();
		});
		navigator.mediaSession.setActionHandler('pause', () => {
			togglePlay();
		});
		navigator.mediaSession.setActionHandler('stop', () => {
			togglePlay();
		});
		navigator.mediaSession.setActionHandler('seekbackward', () => {
			skip(-10);
		});
		navigator.mediaSession.setActionHandler('seekforward', () => {
			skip(10);
		});
		navigator.mediaSession.setActionHandler('previoustrack', () => {
			props.switchTo(-1);
		});
		navigator.mediaSession.setActionHandler('nexttrack', () => {
			props.switchTo(1);
		});
	}

	onBeforeUnmount(() => {
		cleanup();
		window.removeEventListener('resize', handleResize);
	});
});

// Watchers
watch(
	() => props.videoSrc,
	async () => {
		segmentData.value = [];
		// New source — the intro/outro flags of the previous episode must not
		// suppress auto-skip in the new one.
		alreadySkipped.value = [];
		// A stale error overlay (or pending retry restore) from the previous
		// episode must never cover or interfere with the next source.
		cancelPendingRestore();
		cancelPendingSyncTrigger();
		clearVideoError();
		// await loadIntroData();
	},
);

// Exposed properties for parent components
defineExpose({
	videoData,
	videoLoading,
	trigger: (action: string, value: number | boolean, time = 0) => {
		const video = videoRef.value;
		if (!video) return;

		switch (action) {
			case 'sync-playback': {
				if (typeof value !== 'boolean') return;
				const target = Number.isFinite(time) && time >= 0 ? time : 0;
				runWhenMetadataReady(video, () => {
					if (videoRef.value !== video) return;
					try {
						video.currentTime = target;
					} catch {
						// The source changed or is not seekable yet.
					}
					if (value) {
						// Remote playback is not a user gesture; browsers may
						// reject it. Keep the player consistent instead of
						// leaving an unhandled rejection behind.
						video.play()?.catch(() => {});
					} else {
						video.pause();
					}
				});
				break;
			}
			case 'sync-skip':
			case 'sync-skipTimeline': {
				if (typeof value !== 'number' || !Number.isFinite(value)) return;
				runWhenMetadataReady(video, () => {
					if (videoRef.value !== video) return;
					// server=true suppresses the outgoing owner echo and
					// bypasses the canPlay guard for viewers.
					skip(value, true, true);
				});
				break;
			}
		}
	},
});
</script>

<style scoped>
.btn-intro-skip-container {
	pointer-events: none;
	position: absolute;
	bottom: 3.3rem;
	right: 1rem;
	opacity: 0;
	transition: opacity 300ms ease-in-out;
}

.btn-intro-skip-container.enabled {
	pointer-events: auto;
	opacity: 1;
	z-index: 500;
	transition: opacity 300ms ease-in-out;
}

.internal-video-devinfos-child {
	line-height: 0.8;
	margin-left: -10%;
	margin-top: -3%;
	margin-bottom: -3%;
}

.internal-video-devinfos {
	position: absolute;
	top: 10%;
	left: 0;
	right: 5%;
	background-color: rgba(0, 0, 0, 0.75);
	color: white;
	z-index: 100;
	line-height: 1.5;
	margin: 1rem;
	height: 70%;
}

.video-spinner-container {
	position: absolute;
	top: 50%;
}

.video-spinner {
	width: 5rem;
	height: 5rem;
}

.video-error-container {
	position: absolute;
	top: 50%;
	left: 50%;
	transform: translate(-50%, -50%);
	text-align: center;
	z-index: 300;
	background: rgba(0, 0, 0, 0.85);
	padding: 1.5rem 2rem;
	border-radius: 8px;
	max-width: 80%;
}

.video-error-title {
	color: white;
	font-size: 1.15rem;
	margin-top: 0.75rem;
	margin-bottom: 0.5rem;
}

.video-error-desc {
	color: #cfcfcf;
	margin-bottom: 1rem;
}

.skip {
	position: absolute;
	top: 50%;
	left: 50%;
	color: white;
	opacity: 0;
}

.middle-play button {
	background: none;
	border: none;
	color: white;
}

.middle-play {
	z-index: 100;
	background: none;
	position: absolute;
	border: none;
	top: 50%;
	left: 50%;
	opacity: 0;
	transform: translate(-50%, -50%);
	transition: opacity 150ms ease-in-out;
	cursor: pointer;
	pointer-events: all;
}

.video-container.touched .middle-play {
	pointer-events: all;
	opacity: 1;
}

.skip-left {
	left: 20%;
}

.skip-right {
	left: 80%;
}

.video-container.skipping video {
	opacity: 0.6;
	transition: opacity 400ms ease-in-out;
}

.video-title-container {
	pointer-events: none;
	position: absolute;
	top: 0;
	left: 0;
	right: 0;
	color: white;
	z-index: 100;
	margin: 0.5rem;
	font-size: 27px;
	opacity: 0;
	transition: opacity 300ms ease-in-out;
	text-shadow: 2px 2px 10px #000000;
}

.video-container.hovered .video-title-container,
.video-container:focus-within .video-title-container,
.video-container.paused .video-title-container {
	opacity: 0.8;
}

*,
*::before,
*::after {
	box-sizing: border-box;
}

body {
	margin: 0;
}

.video-container {
	position: relative;
	width: 90%;
	max-width: 1000px;
	display: flex;
	justify-content: center;
	margin-inline: auto;
	background-color: black;
}

.video-container.theater,
.video-container.full-screen {
	max-width: initial;
	width: 100%;
}

.video-container.theater {
	max-height: 90vh;
}

.video-container.full-screen {
	max-height: 100vh;
}

video {
	width: 100%;
}

.video-controls-container {
	position: absolute;
	bottom: 0;
	left: 0;
	right: 0;
	color: white;
	z-index: 100;
	opacity: 0;
	transition: opacity 150ms ease-in-out;
}

.video-controls-container::before {
	content: '';
	position: absolute;
	bottom: 0;
	background: linear-gradient(to top, rgba(0, 0, 0, 0.75), transparent);
	width: 100%;
	aspect-ratio: 6 / 1;
	z-index: -1;
	pointer-events: none;
}

.video-container.hovered .video-controls-container,
.video-container:focus-within .video-controls-container,
.video-container.paused .video-controls-container {
	opacity: 1;
}

.video-controls-container .controls {
	display: flex;
	gap: 0.5rem;
	padding: 0.25rem;
	align-items: center;
}

.video-controls-container .controls button {
	background: none;
	border: none;
	color: inherit;
	padding: 0;
	height: 30px;
	width: 30px;
	font-size: 1.1rem;
	cursor: pointer;
	opacity: 0.85;
	transition: opacity 150ms ease-in-out;
}

.video-controls-container .controls button:hover {
	opacity: 1;
}

.video-container.paused .pause-icon {
	display: none;
}

.video-container:not(.paused) .play-icon {
	display: none;
}

.video-container.theater .tall {
	display: none;
}

.video-container:not(.theater) .wide {
	display: none;
}

.video-container.full-screen .open {
	display: none;
}

.video-container:not(.full-screen) .close {
	display: none;
}

.volume-high-icon,
.volume-low-icon,
.volume-muted-icon {
	display: none;
}

.video-container[data-volume-level='high'] .volume-high-icon {
	display: block;
}

.video-container[data-volume-level='low'] .volume-low-icon {
	display: block;
}

.video-container[data-volume-level='muted'] .volume-muted-icon {
	display: block;
}

.volume-container {
	display: flex;
	align-items: center;
}

.volume-slider {
	width: 0;
	transform-origin: left;
	transform: scaleX(0);
	transition:
		width 150ms ease-in-out,
		transform 150ms ease-in-out;
}

.volume-container:hover .volume-slider,
.volume-slider:focus-within {
	width: 100px;
	transform: scaleX(1);
}

.duration-container {
	display: flex;
	align-items: center;
	gap: 0.25rem;
	flex-grow: 1;
}

.video-container.captions .captions-btn {
	border-bottom: 3px solid red;
}

.video-controls-container .controls button.wide-btn {
	width: 50px;
}

.timeline-container {
	height: 7px;
	margin-inline: 0.5rem;
	cursor: pointer;
	display: flex;
	align-items: center;
}

.timeline {
	background-color: rgba(100, 100, 100, 0.5);
	height: 3px;
	width: 100%;
	position: relative;
}

.timeline-buffer {
	height: 2px;
	width: 100%;
	position: absolute;
}

.timeline-buffer::before {
	content: '';
	position: absolute;
	left: calc(100% - calc(1 - var(--buffer-start)) * 100%);
	top: 0;
	bottom: 0;
	right: calc(100% - var(--buffer-end) * 100%);
	background-color: rgb(99, 99, 99);
	border-radius: 50px;
}

.timeline-intro-skip {
	height: 2px;
	width: 100%;
	position: absolute;
}

.timeline-intro-skip::before {
	z-index: 1;
	content: '';
	position: absolute;
	left: calc(100% - calc(1 - var(--intro-skip-start)) * 100%);
	top: 0;
	bottom: 0;
	right: calc(100% - var(--intro-skip-end) * 100%);
	background-color: rgb(0, 165, 247);
	border-radius: 50px;
}

.timeline::before {
	content: '';
	position: absolute;
	left: 0;
	top: 0;
	bottom: 0;
	right: calc(100% - var(--preview-position) * 100%);
	background-color: rgb(150, 150, 150);
	display: none;
	border-radius: 50px;
	z-index: 50;
}

.timeline::after {
	content: '';
	position: absolute;
	left: 0;
	top: 0;
	bottom: 0;
	right: calc(100% - var(--progress-position) * 100%);
	background-color: red;
	border-radius: 50px;
	z-index: 51;
}

.timeline .thumb-indicator {
	--scale: 0;
	position: absolute;
	transform: translateX(-50%) scale(var(--scale));
	height: 200%;
	top: -50%;
	left: calc(var(--progress-position) * 100%);
	background-color: red;
	border-radius: 50%;
	transition: transform 150ms ease-in-out;
	aspect-ratio: 1 / 1;
	z-index: 51;
}

.timeline .preview-img {
	position: absolute;
	height: 80px;
	aspect-ratio: 16 / 9;
	top: -1.5rem;
	transform: translate(-50%, -100%);
	left: calc(var(--preview-position) * 100%);
	border-radius: 0.25rem;
	border: 2px solid white;
	display: none;
}

.timeline .time-info-timeline-indicator {
	position: absolute;
	height: 10px;
	top: -1rem;
	transform: translate(-50%, -100%);
	left: calc(var(--preview-position) * 100%);
	display: none;
}

.thumbnail-img {
	position: absolute;
	top: 0;
	left: 0;
	right: 0;
	bottom: 0;
	width: 100%;
	height: 100%;
	display: none;
}

.video-container.scrubbing .thumbnail-img {
	display: block;
}

.video-container.scrubbing .preview-img,
.timeline-container:hover .time-info-timeline-indicator {
	display: block;
}

.video-container.scrubbing .preview-img,
.timeline-container:hover .preview-img {
	display: block;
}

.video-container.scrubbing .timeline::before,
.timeline-container:hover .timeline::before {
	display: block;
}

.video-container.scrubbing .thumb-indicator,
.timeline-container:hover .thumb-indicator {
	--scale: 1;
}

.video-container.scrubbing .timeline,
.timeline-container:hover .timeline {
	height: 100%;
}

.video-container.scrubbing .timeline-buffer,
.timeline-container:hover .timeline-buffer {
	height: 100%;
}

.video-container.scrubbing .timeline-intro-skip,
.timeline-container:hover .timeline-intro-skip {
	height: 100%;
}
</style>
