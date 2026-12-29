# StuTor Android, secret-game and chat-sheet repair

## Scope and preservation

This continues the existing StuTor managed mobile workspace and source. The Manual unlock stays at 20 taps and points to the original Skystrike/Skybreak game. The Firebase client configuration, Cloudflare integration/Worker source, native application identifiers and game WASM/PCK binary assets remain unchanged. No replacement scaffold, new game, release publication, Firebase rules deployment, Cloudflare deployment, DNS change, database migration or message send is part of this work.

## Phone-edge styling

The shared screen wrapper previously used the generic NativeWind `bg-background` while StuTor drew its separate active palette inside it. Those outside safe-area pixels could therefore be white/black rather than the app's color. The root's automatic status bar also could disagree with StuTor's palette, and Android navigation styling was not synchronized.

The new root surface and safe-area wrapper paint the actual StuTor background. Native SystemUI root pixels and status/navigation icon styles follow theme, route and app resume. Modern edge-to-edge backgrounds are controlled by the app surface, not retired status-bar background setters. The SDK57-compatible `expo-navigation-bar` plugin disables Android's three-button contrast scrim while explicit light/dark icons provide contrast. The original branded splash background stays `#072359`. Loading-screen safe insets now protect the bottom credit. The secret-game route hides system bars and restores them on exit.

## Existing native Skystrike startup

The non-threaded native Godot export loads from app-private `file://` storage. Its generic browser capability check treated the local origin's missing Secure Context as fatal even when the non-threaded runtime had the remaining required capabilities. The native bootstrap now filters only that specific feature for local file origins; WebGL2 and other missing features still fail, and remote sources keep their secure-context checks.

Local file fetches that fail or return Android status-zero responses now fall back to XHR ArrayBuffer loading and a normalized successful `Response` that Godot can consume. Normal successful fetch remains unchanged. Executed bootstrap tests cover successful local startup, normal fetch, status-zero normalization, a missing local binary, a missing WebGL2 capability, and retained remote secure-context requirements. The original chunk assembly and game data remain intact.

## Adjustable chat media picker

The same emoji/GIF/sticker picker now has Compact/Half/Full snapping with a draggable handle and accessible size actions. The media grid retains its own scrolling gestures; the existing typed GIPHY server proxy and direct/group callbacks remain in place. Search, theming, real safe insets and Android keyboard resize compensation are retained. The formerly inert See more action now requests additional results up to the server's supported limit, and then refreshes.

Short sheets below 400 pixels now use compact controls instead of consuming the entire viewport with fixed headers. The search field, tabs, close control and accessible drag handle remain. Nonessential headings/size buttons/attribution are hidden at those heights, and See more remains reachable in the scrollable grid footer. Quantitative tests cover 300–360-pixel keyboard viewports at 320–390-pixel widths and a scrollable degraded layout below 220 pixels. Sticker trending is no longer incorrectly labelled Recents. All three shared safe-area layers now have explicit flex/minimum-height bounds instead of relying only on utility classes.

## Verification evidence

- Final full regression run: **715 passed; one pre-existing logout test skipped** across 106 test files.
- TypeScript checks passed.
- Executed native bootstrap tests: six scenarios passed, including Android status-zero fetch normalization.
- Executed original Manual handler: no navigation through 19 taps, exactly one `/skybreak` navigation on tap 20, no additional navigation after unlock.
- Expo config introspection passed with the original Android/iOS identifier `space.manus.stutor.t160668236698880` and the new system-bar plugins.
- Web static export and Android JavaScript bundle export succeeded. This ARM64 sandbox cannot execute Expo's x86-64 Hermes compiler; the verification export used `--no-bytecode` only. The app's production engine configuration was not changed, and this is not an APK/AAB build.
- Protected GIPHY key absent from the compiled output text files.
- My Browser showed the original web game at its playable SKYSTRIKE Start screen.
- Supplied tutor account signed in successfully; existing connected conversation opened without a message send. Picker Half to Full expansion worked in My Browser.
- Supplied student account also signed in successfully on the configured managed Preview; its existing student home screen and connected-learning state rendered normally.

The two account checks used the same app's configured managed Preview and Metro-origin sessions separately. This avoided clearing saved browser state when My Browser's container-scroll operation was unavailable. Incidental presence, read-receipt and profile synchronization during sign-in was explicitly authorized; no messages were sent and no deliberate profile/connection changes were made.

## Installed Android limitation

A web screenshot or JavaScript export does not verify native WebView, phone system bars, device keyboard or touch behavior. These fixes need a **new Dashboard Android build installed on the phone**; an already-installed older APK will not gain native module/config changes merely because Preview source changed. No APK/AAB was built or published in this task. Android compatibility targets the app's supported Android versions with a current compatible WebView and WebGL2-capable GPU; every phone model is not verified.

## References

- Expo system bars: https://docs.expo.dev/develop/user-interface/system-bars/
- Expo SDK57 NavigationBar: https://docs.expo.dev/versions/v57.0.0/sdk/navigation-bar/
- Android edge-to-edge and system-bar protection: https://developer.android.com/develop/ui/views/layout/edge-to-edge

## Follow-up experience improvements — 2026-10-25

The existing StuTor app, native identity, Firebase/Cloudflare integrations and bundled games are retained; no replacement scaffold was introduced.

**Offline inbox.** UID/generation-fenced device storage retains the conversation list and up to the latest 100 loaded messages per thread. Never-cached, loading/error and genuinely loaded-empty states are distinct. Private cached history is cleared on logout. Media never downloaded is not promised offline, and signed URLs are stripped from persistent history.

**Lean GIF/sticker picker.** The oversized title/subtitle, visible height buttons and Trending heading were removed at every height. Compact search/mode controls and an accessible draggable snap handle preserve grid space, original GIPHY proxy and selection/send behavior.

**Smart Notes.** Account-scoped serialized saves, last-record merging, accurate local-only feedback, retry/search/sort, and pin/delete result fencing across A-to-B-to-A account changes. Existing notes, drawings and limits remain intact. No cloud synchronization is implied and test fixtures did not modify actual notes.

**Ball/Bounce Breaker.** The original Profile developer-message game retains unlock, seven levels, scoring keys and powerups. Fixed-step timing, bounded catch-up and transform-based rendering reduce frame-dependent motion and layout work. Actual phone frame pacing remains unmeasured; no universal FPS is claimed.

**Photo/video gallery.** Photo button and collage Add open a dedicated recent-media sheet; paperclip remains Documents and camera remains separate. SDK57 photos/videos-only access, limited-library handling, real albums, 60-item paging, ten ordered selections, local review and explicit composer Send. Browser mode exposes only a user-gesture media chooser, not private-library enumeration. No Google Photos/Meta integrations are invented. Videos preview paused, use their correct MIME for sharing and remain subject to codec support and the final 20 MB limit.

**Related repairs.** Image failure no longer invokes an undefined setter; offline copy and retry are honest. Camera press events no longer become retake indexes. Stale picker results, batch progress, reply/edit state and delayed composer cleanup are fenced by UID/chat generation. Batch cancellation retains unattempted selections and avoids repeated queue alerts.

### Verification and the approved backend exception

The integrated suite passed **792 tests**, with **one existing skipped test**; TypeScript passed. The final affected suite passed 55 tests after the delayed-Send cleanup fence. Web, Android and iOS JavaScript export succeeded with `--no-bytecode`; this is not a native app build. Tests used isolated synthetic data. Both supplied account sign-ins were verified in the preceding repair; the subsequent My Browser view timed out, so no full fresh browser interaction pass is claimed for this follow-up.

The user explicitly approved one live exception: add `video/mp4`, `video/webm`, `video/quicktime` to `stutor-attachments-worker`. Its original deployed module and current 100% version were inspected; only the MIME declaration was changed through the content-only API. Read-back retained authorization, the 20 MB guard, binding names/types and critical values, compatibility settings, usage, tails and logging. Health returned **200** and browser-origin CORS OPTIONS **204**, without uploads/messages.

Prior attachment version: `39547209-a901-45d5-8c60-bf02e6af8e79`. New version: `c4a644f5-231c-4efa-99a0-a6a7f48f04be`, serving 100%; deployment `89ad705d-032c-4361-b08a-e8a7924cf1ce`. No chat Worker, Firebase rules, DNS, bindings/secrets, schedules, database migrations, native release build or app publication were changed.

### Remaining follow-up

A fresh installed Android build/device checks are required for native gallery permissions, picker/codec handling, touch/keyboard behavior, offline cold restart and Ball Breaker frame pacing. Earlier Android bars and Skystrike native WebView checks remain open. An older installed APK does not gain native changes from Preview source alone.

The later request to compress **all attachment formats** has a separate pending confirmation for photo quality, 720p video/AAC audio, a compatible native compressor, safe lossless documents and cancellation. Existing photo optimization is retained; video/audio/PDF transcoding and a guarantee that every already-compressed file becomes smaller are **not** claimed. No extra compressor or backend compression service was added without that confirmation.

## Confirmed compression, voice playback and notification source — 2026-10-25

The compression confirmation and Android MP3 fallback supersede the earlier pending-compression paragraph above. The existing app, native identity, Firebase/Cloudflare and original games remain in place.

### Local media preparation

Photos use aspect-preserving adaptive sizing and smaller-only selection, with conservative readability and animation/transparency checks. Videos target a 1280-pixel long edge/720p-class output and a usable bitrate floor rather than destroying quality to fit a long clip. Imported Android audio uses the expressly approved 64 kb/s MP3 fallback; iOS uses AAC/M4A. New native voice recordings remain AAC/M4A. Original and compressed audio durations are inspected locally without playing sound; trimmed/unverified results are rejected. PDFs retain original searchable content/format because no vetted lossless PDF rewrite was added. No rasterization or automatic ZIP wrapping occurs.

Preparation is local, sequential, progress/cancel aware, and separate from upload. Only a valid smaller output replaces an original; the final upload remains limited to 20 MiB. Originals, captions and replies are retained on preparation failure. Account/chat generation guards discard stale work. A cancelled batch keeps unattempted items; already attempted failed items are retried from the thread instead of creating duplicate sends. Cancellation is checked after upload and before message submission, and intentional cancellation does not enter automatic retry. A server-accepted message cannot be transactionally unsent merely by cancelling the client request.

### Compact voice playback

Sent/received voice controls provide play/pause, elapsed/total time, a tappable/draggable timeline and 1x/1.5x/2x speed. Dragging updates the rail locally and commits one native seek on release instead of flooding the decoder. Real metering samples are recorded for new voice notes; older recordings without valid samples show a neutral progress rail, never invented audio peaks. Position is retained when paused; scope/background cleanup is coordinated and exception-safe. Unsupported seeking/speed/loading remains recoverable. No private audio was decoded/backfilled for tests.

### Notification source, not a production delivery claim

The client sends only opaque committed message/conversation identifiers plus an optional active connection alias to the existing API server. Firebase JWT identity, owned profile, active connection/group membership, committed-message authorship, blocks, recipient settings and bounded deduplication are verified before the server constructs a generic sender/group name plus **New message** payload. Reconnect aliases retain canonical chat routing. Existing focus/calendar/connection handlers remain separate; foreground message controls respect quiet hours and mutes.

**Production push is intentionally not enabled.** `STUTOR_MESSAGE_PUSH_RELAY_ENABLED` remains off. Expo project/native credentials, a separately approved relay/provider deployment and real-device delivery checks are required. The existing token/presence Firestore rules permit authenticated GET; no rules were weakened or deployed. New private mute-map and exact-thread metadata are gated behind the unconfigured `EXPO_PUBLIC_PRIVATE_PUSH_REGISTRY_READY` flag pending separately approved registry privacy hardening. Remote mute synchronization, durable cross-instance deduplication and reliable closed-app delivery are not claimed complete.

### Managed Preview compatibility

A concrete modern Metro/NativeWind virtual stylesheet event crash was repaired with a versioned minimal CSS-interop patch, preserving older event data while adding modern root/change maps. The actual managed pnpm 11 toolchain and compatible NativeWind v4 patch are pinned; reviewed lifecycle permissions and the patch are declared in `pnpm-workspace.yaml`. This is a compatibility correction, not a framework/scaffold replacement.

Native compression, gallery permissions, system bars, WebView game loading, voice touch/playback and measured game frame pacing still require a fresh Dashboard Android build and installed-device checks. No native release build, app publication, new push test, personal-library access or production message upload was performed. The earlier approved attachment MIME update remains the sole live backend change.

### Final integrated source evidence

The final full suite passed **876 tests**, with **one existing test skipped**, across **128 passing test files**. The focused final compatibility/relay/cancel/player suite also passed 32 tests. The single read-only integration review found reconnect authorization, post-upload cancellation and invalid-player cleanup issues; all three were corrected with regression coverage. The hoisted Metro dependency fix is also enforced through an idempotent, version-gated project postinstall hook so a fresh installation cannot silently bypass it.

Native build/device checks and separately authorized production push setup remain open. No broader Worker deployment, real notification/media test, Firebase rule deployment or app publication was performed.

Final TypeScript and API build checks passed. The final web, Android and iOS JavaScript export succeeded with `--no-bytecode`; no APK/AAB/IPA or app publication was created. API health remained HTTP 200, and Metro Preview is restored separately on its fixed port after export to avoid concurrent cache writes.

## Screenshot-led Android chat and gallery follow-up — 25 October 2026

The current source corrects the narrow/tall voice and PDF containers with a concrete phone-bounded width throughout the message-row layout chain, compact native voice controls, and consistently sized image/video/file cards. Routine preparation/voice-send/forward-success alerts are removed; preparation information remains inline, while real failures and destructive actions retain useful feedback. PDF download completion returns success/failure and always exits its busy state; resource/account changes, cancellation and repeated taps are fenced.

The photo/video gallery now has compact/half/full draggable snap heights and accessible resizing, retained ordered selections, safe insets and reachable preview controls. Library query/access/asset-resolution failures expose the native system photo/video picker, not Documents. Limited and denied permissions remain explicit, camera stays separate, and the paperclip remains the document action. Broad all-files access was not added. These are source/fixture checks, not a claim that the actual phone's storage permissions have been exercised.

Chat work now preserves unchanged individual message references, separates palette subscriptions from chat data, keeps row actions pointed at current state, and coalesces account-fenced device-cache serialization with a bounded delay/background flush. The textbox keeps its own draft state; inbox rows/filtering are memoized, and voice decoders are created only after a user playback action. Unrelated clock ticks no longer invalidate every ordinary history row. These changes remove identified sources of avoidable work; no phone FPS or end-to-end network latency is claimed.

The replacement GIPHY key was saved through protected server settings and the API process was restarted. Validated GIF and sticker search/trending each returned HTTP 200 and six items. The key is not recorded here, in source, in public/native variables or in the continuation archive. Native development-host inference now preserves HTTPS for managed cloud/exps origins while keeping HTTP for true local/LAN Expo addresses.

Tutor note publication and schedule creation/update/rescheduling/cancellation are wired to the trusted targeted-learning relay using opaque committed resource identifiers. Server policy verifies tutor/resource ownership, active student audience, recipient controls and generic lock-screen content. Notification taps authorize the current account and use a safe own-account overview while a valid new resource is not yet cached. **Live background/closed-app student notifications are not enabled or verified:** separate trusted API/provider deployment, Expo/native credentials and a real device test remain necessary. No real note/schedule mutation, push test, extra Worker/Firebase-rule deployment or app publication was performed.

The user authorized a managed Android development APK step. The available registered tools do not expose that build operation, and the authorized My Browser connection repeatedly timed out; no successful Dashboard build was started and no APK is claimed. Use the existing workspace's Dashboard Android Build control from the newly saved source, then install it to verify gallery access, keyboard/touch, media playback and push. The original native identity, integrations and bundled games remain intact.

Current follow-up full-suite result: **942 tests passed; one pre-existing test skipped**, across 139 passing test files. Six executed PDF-completion scenarios cover success, unsupported/error return, rejection, repeated taps, cancellation and resource/account reset; the clock memo tests protect pin expiry without ordinary-row invalidation. The completed read-only review's PDF busy-state finding was corrected. The last root type diagnostics were corrected by normalizing the existing dual-role contact metadata and safely checking optional notification data; final TypeScript/platform checks are recorded separately before source saving.

The native JavaScript export also identified an incompatible direct React Navigation focus import in the voice player under Expo SDK 57. It was replaced with the installed Expo Router's own `useIsFocused` export, preserving all blur/background guards rather than disabling the SDK compatibility check. A dedicated regression verifies that real installed API boundary. This correction needs the fresh native binary/device checks described above; no release artifact is implied.

Final saved-source validation for this follow-up: **943 tests passed; one existing test skipped**. Final TypeScript and API build passed. The corrected Android JavaScript export passed with the real Expo Router focus API, `--no-bytecode` and no SDK compatibility-check bypass. This is still not an APK/device result. The protected replacement key is absent from intended source; archive integrity/credential exclusion is checked during export. API/Metro readiness was confirmed on ports 3000/8081. Production student push and the native Dashboard build remain open for the reasons stated above.


## Recorded-voice Send reliability — 2026-10-25

The user reported that an online voice recording completed but tapping Send appeared to do nothing or stay stuck in both Android and Web Preview. Web MediaRecorder supplies a temporary `blob:` object URL, which the previous preflight tried to inspect as a filesystem `File`; this can leave the web attachment-size gate unable to verify its recording. The existing send path now reads the local Blob size before filesystem/native fallbacks, strips codec parameters from the recorded container MIME (for example, WebM/Opus remains correctly identified as `audio/webm`), and gives the recording a matching file extension. This does not change the authenticated Firebase/Cloudflare upload path or the final 20 MB limit.

Send now acquires a synchronous duplicate-tap guard and shows distinct inline “Preparing” and “Sending” states. The full preparation/send path is protected by cleanup so failures do not leave the composer locked; errors appear inline on Web instead of relying on React Native `Alert.alert`, which this starter does not implement on Web. A failed attempted message remains in the conversation with its existing retry action rather than being sent again from a duplicate composer copy; a preflight failure keeps the recording available for retry.

Verification: 18 focused voice/compression tests passed, the full suite passed **950 tests with one pre-existing test skipped**, TypeScript passed, and `git diff --check` passed. The current API/Metro listeners remained healthy. No microphone recording, real message, media upload or production-data mutation was performed. The authenticated end-to-end send is therefore **not claimed**; Android must be checked on the authorized fresh development build and Web Preview send should be confirmed under an authorized session.
