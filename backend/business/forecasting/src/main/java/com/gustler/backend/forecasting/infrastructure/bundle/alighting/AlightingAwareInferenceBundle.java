package com.gustler.backend.forecasting.infrastructure.bundle.alighting;

import com.gustler.backend.forecasting.domain.model.alighting.AlightingAwareSeatPredictor;
import com.gustler.backend.forecasting.domain.model.alighting.AlightingTimeCell;
import com.gustler.backend.forecasting.domain.model.alighting.NumericTreeEnsemble;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 원본 파일, 수치 대조 결과와 운영 적재 검증 근거를 검사하는 불변 모델 번들이다. */
public final class AlightingAwareInferenceBundle {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final List<String> SERVING_ROUTES = List.of(
            "3330",
            "1650",
            "9007",
            "9300",
            "6011",
            "3000",
            "5600",
            "3500"
    );
    private static final String SEAT_ORDER = "f4e11ff4c97b5fa88ef22ec37169c2698da0020efb2a746ea35012108dbd7d18";
    private static final String FULL_ORDER = "c00e89b56ec334f88aec52842102d2745097ac18222c06194f2affa9df4e2095";
    private static final List<String> SERVING_CHECKS = List.of(
            "feature_parity",
            "historical_replay",
            "settlement",
            "runtime_validation"
    );
    private static final List<String> OBSERVATION_BOUND_CHECKS = List.of("historical_replay", "settlement");

    private final AlightingAwareSeatPredictor predictor;
    private final Map<String, JsonNode> statistics;
    private final JsonNode manifest;
    private final JsonNode statisticsManifest;
    private final String digest;
    private final JsonNode extendedHours;

    private AlightingAwareInferenceBundle(
        AlightingAwareSeatPredictor predictor,
        Map<String, JsonNode> statistics,
        JsonNode manifest,
        JsonNode statisticsManifest,
        String digest,
        JsonNode extendedHours
    ) {
        this.predictor = predictor;
        this.statistics = Map.copyOf(statistics);
        this.manifest = manifest.deepCopy();
        this.statisticsManifest = statisticsManifest.deepCopy();
        this.digest = digest;
        this.extendedHours = extendedHours;
    }

    JsonNode extendedHours() {
        return extendedHours;
    }

    public AlightingAwareSeatPredictor predictor() {
        return predictor;
    }

    /** 호출자가 고정 통계를 변경하지 못하도록 JSON 복사본을 제공한다. */
    public JsonNode statistics(String route) {
        JsonNode node = statistics.get(route);
        if (node == null) {
            throw new IllegalArgumentException("통계가 없는 노선이다");
        }
        return node.deepCopy();
    }

    public static AlightingAwareInferenceBundle load(Path directory) throws IOException {
        return load(directory, false, false, null);
    }

    /** 고정 통계를 읽는다. 비활성 번들도 허용하되 파일과 입력 계약은 같은 기준으로 검증한다. */
    public static AlightingAwareInferenceBundle loadForStatistics(Path directory) throws IOException {
        JsonNode manifest = JSON.readTree(readFile(directory.resolve("manifest.json")));
        return bool(manifest, "serving_ready") ? loadForServing(directory) : load(directory);
    }

    public static AlightingAwareInferenceBundle loadForServing(Path directory) throws IOException {
        return loadForServing(directory, false);
    }

    /**
     * 운영 번들을 적재한다. 실제 관측 없이 만든 합성 번들은 재생과 정산을 검증할 수 없다.
     * 합성 번들은 생략한 검증을 {@code runtime.unverified_checks}에 기록하고 {@code synthetic_fixture}로 표시한다.
     *
     * @param allowSyntheticFixture 표시된 합성 번들을 허용할지 정한다. 로컬 개발 환경에서만 켠다.
     *     허용하더라도 수치 대조와 후보 런타임 검증은 다른 확정 번들과 같은 기준으로 수행한다
     */
    public static AlightingAwareInferenceBundle loadForServing(
        Path directory,
        final boolean allowSyntheticFixture
    )
        throws IOException {
        return loadForServing(directory, allowSyntheticFixture, System.getenv("MODEL_BUNDLE_IDENTIFIER_MIGRATION"));
    }

    static AlightingAwareInferenceBundle loadForServing(
        Path directory,
        boolean allowSyntheticFixture,
        String migrationApproval
    ) throws IOException {
        return load(directory, true, allowSyntheticFixture, migrationApproval);
    }

    public String digest() {
        return digest;
    }

    public List<String> routes() {
        return List.copyOf(texts(statisticsManifest.get("routes")));
    }

    public JsonNode manifest() {
        return manifest.deepCopy();
    }

    public Set<LocalDate> holidays() {
        Set<LocalDate> dates = texts(statisticsManifest.get("holiday_dates")).stream().map(LocalDate::parse)
            .collect(Collectors.toCollection(HashSet::new));
        JsonNode extension = manifest.get("extended_holiday_dates");
        if (extension != null) {
            dates.addAll(texts(extension).stream().map(LocalDate::parse).toList());
        }
        return Set.copyOf(dates);
    }

    private static AlightingAwareInferenceBundle load(
        Path directory,
        final boolean serving,
        final boolean allowSyntheticFixture,
        String migrationApproval
    ) throws IOException {
        require(!Files.isSymbolicLink(directory), "번들 디렉터리는 심볼릭 링크일 수 없다");
        byte[] manifestBytes = readFile(directory.resolve("manifest.json"));
        JsonNode manifest = JSON.readTree(manifestBytes);
        require(text(manifest, "schema").equals("alighting-inference-bundle-v1"), "번들 스키마가 다르다");
        require(text(manifest, "model").equals("alighting-gate-base-and-pool"), "모델 종류가 다르다");
        AlightingAwareConfirmedServingVerification.verifyInputProfile(manifest);
        require(bool(manifest, "serving_ready") == serving, "번들의 serving_ready 값이 요청한 적재 방식과 다르다");
        require(texts(manifest.get("output_targets")).equals(List.of("after-alighting-estimated", "departure-zero")),
            "출력 의미가 다르다");
        Map<String, JsonNode> files = readDeclaredFiles(directory, manifest);
        validateFeatureContract(files);
        JsonNode statsManifest = required(files, "statistics-manifest.json");
        List<String> routes = statisticsRoutes(statsManifest, files);
        Map<String, JsonNode> statistics = readStatistics(files, routes);
        AlightingAwareSeatPredictor predictor = readPredictor(files);
        JsonNode extended = files.get("extended-hours.json");
        if (extended != null) {
            validateExtendedHours(extended, routes);
            require(AlightingAwareConfirmedServingVerification.isConfirmed(files), "확정 입력이 필요한 시간 확장 모델이다");
        }
        String manifestDigest = digest(manifestBytes);
        if (serving) {
            String previous = approvedPreviousSource(manifestDigest, migrationApproval);
            verifyServing(manifest, files, allowSyntheticFixture, previous);
            verifyGolden(predictor, required(files, "golden.json"));
            verifyGolden(predictor, required(files, "boundaries.json"));
        }
        return new AlightingAwareInferenceBundle(
                predictor,
                statistics,
                manifest,
                statsManifest,
                manifestDigest,
                extended
        );
    }

    private static List<String> statisticsRoutes(JsonNode manifest, Map<String, JsonNode> files) {
        require(text(manifest, "schema").equals("alighting-statistics-v1"), "통계 스키마가 다르다");
        List<String> routes = texts(manifest.get("routes"));
        require(hasValidRoutes(routes), "통계 노선 목록이 비었거나 잘못됐다");

        JsonNode routeReference = required(files, "route-reference.json");
        List<String> referencedRoutes = array(routeReference.get("routes")).valueStream()
            .map(reference -> text(reference, "modelRoute"))
            .toList();
        for (String route : routes) {
            require(referencedRoutes.stream().filter(route::equals).count() == 1, "노선 참조가 없거나 중복됐다");
        }
        return routes;
    }

    private static Map<String, JsonNode> readDeclaredFiles(Path directory, JsonNode manifest) throws IOException {
        JsonNode declarations = manifest.get("files");
        require(declarations != null && declarations.isObject(), "파일 목록이 없다");
        Map<String, JsonNode> files = new HashMap<>();
        for (String name : declarations.propertyNames()) {
            require(hasSafeFileName(name), "잘못된 파일 이름이다");
            byte[] content = readFile(directory.resolve(name));
            require(digest(content).equals(text(declarations, name)), "파일 해시가 다르다: " + name);
            files.put(name, JSON.readTree(content));
        }
        return files;
    }

    private static void validateFeatureContract(Map<String, JsonNode> files) {
        JsonNode contract = required(files, "feature-contract.json");
        require(text(contract, "schema").equals("alighting-feature-contract-v1"), "입력 계약이 다르다");
        require(orderDigest(contract, "seat_features").equals(SEAT_ORDER), "좌석 입력 순서가 다르다");
        require(orderDigest(contract, "probability_features").equals(FULL_ORDER), "확률 입력 순서가 다르다");
        require(!bool(contract, "prior_shift"), "원본에 없는 확률 보정이다");
        require(text(contract, "seat_dtype").equals("float32"), "좌석 정밀도가 다르다");
        require(text(contract, "probability_dtype").equals("float64 from float32 X_time + int64 h"), "확률 정밀도가 다르다");
        require(text(contract, "seat_target").equals("after-alighting-estimated")
            && text(contract, "probability_target").equals("departure-zero"), "입력 계약의 출력 의미가 다르다");
        AlightingAwareConfirmedServingVerification.verifyInputProfile(contract);
    }

    private static boolean hasValidRoutes(List<String> routes) {
        return !routes.isEmpty() && routes.stream().distinct().count() == routes.size()
            && routes.stream().allMatch(route -> route.matches("[A-Za-z0-9][A-Za-z0-9-]{0,31}"));
    }

    private static Map<String, JsonNode> readStatistics(Map<String, JsonNode> files, List<String> routes) {
        Map<String, JsonNode> statistics = new HashMap<>();
        for (String route : routes) {
            JsonNode stats = required(files, "statistics-" + route + ".json");
            require(text(stats, "route").equals(route), "통계 노선이 다르다");
            require(number(stats.get("min_per_stop")) > 0, "정류장 이동시간이 잘못됐다");
            require(hasRequiredStatistics(stats), "통계 자료가 빠졌다");
            AlightingAwareConfirmedServingVerification.verifyInputProfile(stats);
            statistics.put(route, stats);
        }
        return statistics;
    }

    private static AlightingAwareSeatPredictor readPredictor(Map<String, JsonNode> files) {
        JsonNode constants = required(files, "constants.json");
        require(text(constants, "target").equals("after"), "좌석 목표가 다르다");
        require(integers(constants.get("classes")).equals(List.of(0, 1, 2)), "gate 클래스 순서가 다르다");
        return new AlightingAwareSeatPredictor(
                model(required(files, "base.json")),
                model(required(files, "gate.json")),
                model(required(files, "pool.json")),
                number(constants.get("middle"))
        );
    }

    private static byte[] readFile(Path file) throws IOException {
        require(!Files.isSymbolicLink(file) && Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS),
            "일반 파일만 읽을 수 있다: " + file);
        require(Files.size(file) <= 32L * 1024 * 1024, "번들 파일은 32MiB 이하여야 한다");
        return Files.readAllBytes(file);
    }

    private static void validateExtendedHours(JsonNode extended, List<String> routes) {
        require(text(extended, "schema").equals("alighting-extended-six-v1"), "시간 확장 스키마가 다르다");
        require(texts(extended.get("features")).equals(List.of(
                "seats",
                "capacity",
                "stop",
                "horizon",
                "minute",
                "off_day"
        )),
            "시간 확장 입력 순서가 다르다");
        JsonNode entries = extended.path("routes");
        require(entries.isObject() && entries.size() == routes.size(), "시간 확장 노선이 다르다");
        for (String route : routes) {
            JsonNode bands = entries.path(route).path("settlement");
            require(bands.isObject() && bands.size() == 6, "시간 확장 정산 구간이 다르다: " + route);
            for (String name : AlightingTimeCell.extendedKeys()) {
                JsonNode params = bands.path(name);
                require(array(params.get("lam")).size() == 8, "시간 확장 정산 계수 개수가 다르다");
                for (JsonNode rate : array(params.get("lam"))) {
                    require(number(rate) > 0, "시간 확장 승차율이 잘못됐다");
                }
                final double probability = number(params.get("p"));
                require(hasValidSettlementParameters(probability, params), "시간 확장 정산 계수가 잘못됐다");
            }
        }
    }

    // 변환 도구가 출력한 '새 운영 manifest 해시:이전 검증 원본 해시'는 번들 밖에서만 받는다.
    private static String approvedPreviousSource(String manifestDigest, String approval) {
        if (approval == null || !approval.matches(manifestDigest + ":[a-f0-9]{64}")) {
            return null;
        }
        return approval.substring(manifestDigest.length() + 1);
    }

    private static void verifyServing(
        JsonNode manifest,
        Map<String, JsonNode> files,
        final boolean allowSyntheticFixture,
        String previousSource
    ) {
        JsonNode runtime = manifest.get("runtime");
        require(runtime != null && runtime.isObject(), "운영 적재 계약이 없다");
        require(text(runtime, "feature_contract_version").equals("alighting-online-v1"), "운영 입력 프로필이 다르다");
        require(text(runtime, "release_id").matches("[A-Za-z0-9][A-Za-z0-9._-]{0,79}"), "릴리스 ID가 올바르지 않다");
        List<String> routes = texts(required(files, "statistics-manifest.json").get("routes"));
        final boolean confirmed = AlightingAwareConfirmedServingVerification.isConfirmed(files);
        verifyServingRoutes(
                runtime,
                files,
                routes,
                confirmed
        );
        verifyStatisticsCutoff(runtime, files, routes);
        String expectedScope = "weekday-rush-6-10-17-21-horizon-1-12";
        if (files.containsKey("extended-hours.json")) {
            expectedScope = "all-hours-horizon-1-12";
        }
        require(text(runtime, "scope").equals(expectedScope), "지원하는 시간대 또는 예보 거리가 다르다");
        String evidenceDigest = verifySourceManifest(
                manifest,
                runtime,
                files,
                routes,
                previousSource
        );
        List<String> unverified = unverifiedChecks(
                manifest,
                runtime,
                confirmed,
                allowSyntheticFixture
        );
        for (String check : SERVING_CHECKS) {
            if (unverified.contains(check)) {
                require(lacksVerificationFiles(files, check), "실행하지 않은 검증의 결과 파일이 포함되어 있다: " + check);
                continue;
            }
            JsonNode receipt = required(files, "verification-" + check + ".json");
            require(hasMatchingVerification(
                    receipt,
                    check,
                    evidenceDigest,
                    manifest
            ), "운영 적재 검증 근거가 다르다: " + check);
            JsonNode evidence = required(files, "evidence-" + check + ".json");
            if (confirmed) {
                AlightingAwareConfirmedServingVerification.verify(
                        check,
                        receipt,
                        evidence,
                        evidenceDigest,
                        routes
                );
            }
        }
    }

    private static String verifySourceManifest(
        JsonNode manifest,
        JsonNode runtime,
        Map<String, JsonNode> files,
        List<String> routes,
        String previousSource
    ) {
        String sourceDigest = text(runtime, "source_manifest_sha256");
        require(sourceDigest.matches("[a-f0-9]{64}"), "원본 manifest의 SHA-256 해시가 없거나 형식이 올바르지 않다");
        JsonNode original = required(files, "verification-source-manifest.json");
        require(text(manifest.get("files"), "verification-source-manifest.json").equals(sourceDigest),
            "검증한 원본 manifest와 다르다");
        require(!bool(original, "serving_ready"), "검증 원본 번들은 비활성 상태여야 한다");
        String evidenceDigest = previousSource == null ? sourceDigest : previousSource;
        if (files.containsKey("extended-hours.json")) {
            require(original.get("files").has("extended-hours.json"), "검증 원본에 시간 확장 모델이 없다");
            List<String> holidays = texts(original.get("extended_holiday_dates"));
            require(!holidays.isEmpty() && holidays.equals(texts(manifest.get("extended_holiday_dates"))),
                "검증 원본과 운영 번들의 공휴일 달력이 다르다");
            JsonNode result = required(files, "evidence-runtime_validation.json").path("result");
            List<String> substitutions = holidayWeekendSubstitutions(original);
            require(substitutions.equals(holidayWeekendSubstitutions(manifest)), "검증 원본과 운영 번들의 공휴일 대체 노선이 다르다");
            verifyExtended(
                    result,
                    evidenceDigest,
                    text(original, "extended_verification_code_sha"),
                    routes,
                    substitutions
            );
        }
        for (String name : original.get("files").propertyNames()) {
            require(text(original.get("files"), name).equals(text(manifest.get("files"), name)),
                "검증 이후 원본 파일이 바뀌었다: " + name);
        }
        return evidenceDigest;
    }

    /**
     * 합성 번들에서 생략한 검증 목록이다. 목록이 없으면 모든 검증을 요구한다.
     * 실제 관측이 필요한 재생과 정산 검증만 생략할 수 있다.
     * 생략한 검증의 결과 파일과 근거 파일이 번들에 있으면 거절한다.
     */
    private static List<String> unverifiedChecks(
        JsonNode manifest,
        JsonNode runtime,
        final boolean confirmed,
        final boolean allowSyntheticFixture
    ) {
        if (!runtime.has("unverified_checks")) {
            return List.of();
        }
        require(allowSyntheticFixture, "합성 번들은 로컬 개발 환경에서만 적재할 수 있다");
        require(manifest.has("synthetic_fixture") && bool(manifest, "synthetic_fixture"), "합성 번들 표시가 없다");
        require(confirmed, "합성 번들도 확정 입력 계약을 따라야 한다");
        List<String> checks = texts(runtime.get("unverified_checks"));
        require(isObservationBoundSelection(checks), "생략할 수 없는 검증이다");
        return checks;
    }

    private static boolean isObservationBoundSelection(List<String> checks) {
        return !checks.isEmpty() && checks.stream().distinct().count() == checks.size()
            && OBSERVATION_BOUND_CHECKS.containsAll(checks);
    }

    private static boolean lacksVerificationFiles(Map<String, JsonNode> files, String check) {
        return !files.containsKey("verification-" + check + ".json")
            && !files.containsKey("evidence-" + check + ".json");
    }

    private static List<String> holidayWeekendSubstitutions(JsonNode node) {
        if (node.has("holiday_weekend_substitution_routes")) {
            return texts(node.get("holiday_weekend_substitution_routes"));
        }
        return List.of();
    }

    static void verifyExtended(
        JsonNode result,
        String sourceDigest,
        String codeSha,
        List<String> routes,
        List<String> substitutions
    ) {
        require(codeSha.matches("[0-9a-f]{40}"), "시간 확장 검증 코드 SHA가 잘못됐다");
        require(text(result, "bundle_manifest_sha256").equals(sourceDigest), "시간 확장 검증 후보가 다르다");
        require(text(result, "verification_code_sha").equals(codeSha), "시간 확장 검증 코드가 다르다");

        Map<String, Set<String>> remaining = new HashMap<>();
        for (String route : routes) {
            remaining.put(route, new HashSet<>(AlightingTimeCell.keys()));
        }
        for (JsonNode row : array(result.get("extended_hours"))) {
            Set<String> cells = remaining.get(text(row, "route"));
            require(cells != null && cells.remove(text(row, "cell")), "시간 확장 검증 노선 또는 시간이 중복되거나 잘못됐다");
            final int published = integer(row.get("published"));
            final int settled = integer(row.get("settled"));
            require(settled > 0 && settled <= published, "시간 확장 발행 또는 정산 근거가 부족하다");
        }
        require(hasValidHolidaySubstitutions(substitutions, routes, result), "공휴일 대체 노선이 잘못됐다");
        for (String route : substitutions) {
            require(remaining.get(route).equals(Set.of("holiday-day", "holiday-night")),
                "공휴일 대체에는 같은 노선의 주말 낮, 야간 검증이 필요하다");
            remaining.get(route).clear();
        }
        require(remaining.values().stream().allMatch(Set::isEmpty), "시간 확장 검증 노선 또는 시간이 빠졌다");
    }

    private static void verifyServingRoutes(
        JsonNode runtime,
        Map<String, JsonNode> files,
        List<String> routes,
        final boolean confirmed
    ) {
        if (confirmed) {
            require(texts(runtime.get("routes")).equals(routes), "운영 노선과 검증 대상 노선이 다르다");
            AlightingAwareConfirmedServingVerification.verifyContract(runtime, files, routes);
            return;
        }
        require(texts(runtime.get("routes")).equals(SERVING_ROUTES), "검증을 마친 8개 노선만 운영에 사용할 수 있다");
        require(routes.equals(SERVING_ROUTES), "검증을 마친 8개 노선의 통계만 운영에 사용할 수 있다");
    }

    private static boolean hasMatchingVerification(
        JsonNode receipt,
        String check,
        String sourceDigest,
        JsonNode manifest
    ) {
        return text(receipt, "schema").equals("alighting-serving-verification-v1")
            && text(receipt, "check").equals(check) && text(receipt, "status").equals("PASS")
            && text(receipt, "source_manifest_sha256").equals(sourceDigest)
            && text(receipt, "feature_contract_version").equals("alighting-online-v1")
            && integer(receipt.get("verified_cases")) > 0
            && text(receipt, "evidence_file").equals("evidence-" + check + ".json")
            && text(receipt, "evidence_sha256").equals(text(manifest.get("files"), "evidence-" + check + ".json"));
    }

    private static void verifyStatisticsCutoff(JsonNode runtime, Map<String, JsonNode> files, List<String> routes) {
        Instant through = Instant.parse(text(runtime, "data_through"));
        for (String route : routes) {
            JsonNode stats = required(files, "statistics-" + route + ".json");
            for (String cutoff : List.of("events_known_through", "observations_through")) {
                Instant used = OffsetDateTime.parse(text(stats, cutoff).replace(' ', 'T')).toInstant();
                require(!through.isBefore(used), "모델 사용 시작 시각보다 나중의 통계를 사용했다: " + route);
            }
        }
    }

    private static void verifyGolden(AlightingAwareSeatPredictor predictor, JsonNode cases) {
        JsonNode inputs = array(cases.get("seat_inputs"));
        require(!inputs.isEmpty(), "대조 입력이 없다");
        for (int i = 0; i < inputs.size(); i++) {
            AlightingAwareSeatPredictor.Prediction actual = predictor.predict(vector(inputs.get(i)),
                vector(cases.get("probability_inputs").get(i)));
            double[] expected = { number(cases.get("expected_base").get(i)),
                number(cases.get("expected_gate_probabilities").get(i).get(0)),
                number(cases.get("expected_gate_probabilities").get(i).get(1)),
                number(cases.get("expected_gate_probabilities").get(i).get(2)),
                number(cases.get("expected_seats").get(i)), number(cases.get("expected_departure_full").get(i)) };
            double[] result = { actual.base(), actual.gateZero(), actual.gateLow(), actual.gateOther(),
                actual.afterAlightingSeats(), actual.departureFullProbability() };
            for (int j = 0; j < result.length; j++) {
                require(Math.abs(expected[j] - result[j]) <= 1e-9, "대조 예측이 다르다: " + i + "/" + j);
            }
        }
    }

    private static double[] vector(JsonNode input) {
        return array(input).valueStream().mapToDouble(AlightingAwareInferenceBundle::nullableNumber).toArray();
    }

    private static double nullableNumber(JsonNode value) {
        if (value.isNull()) {
            return Double.NaN;
        }
        return number(value);
    }

    private static List<Integer> expectedClasses(NumericTreeEnsemble.Kind kind) {
        return switch (kind) {
        case MULTICLASS -> List.of(0, 1, 2);
        case BINARY -> List.of(0, 1);
        case REGRESSION -> List.of();
        };
    }

    static NumericTreeEnsemble model(JsonNode root) {
        require(text(root, "schema").equals("alighting-numeric-hgb-v1"), "트리 스키마가 다르다");
        NumericTreeEnsemble.Kind kind = switch (text(root, "kind")) {
        case "regression" -> NumericTreeEnsemble.Kind.REGRESSION;
        case "multiclass" -> NumericTreeEnsemble.Kind.MULTICLASS;
        case "binary" -> NumericTreeEnsemble.Kind.BINARY;
        default -> throw new IllegalArgumentException("알 수 없는 트리 종류다");
        };
        List<Integer> classes = integers(root.get("classes"));
        require(classes.equals(expectedClasses(kind)), "트리 클래스 순서가 다르다");
        require(bool(root, "leaf_values_include_learning_rate"), "리프 값의 학습률 적용 방식이 다르다");
        require(texts(root.get("node_fields"))
            .equals(List.of(
                    "feature",
                    "threshold",
                    "missing_left",
                    "left",
                    "right",
                    "value",
                    "leaf"
            )), "노드 열 순서가 다르다");
        List<List<List<NumericTreeEnsemble.Node>>> iterations = array(root.get("trees")).valueStream()
            .map(step -> array(step).valueStream().map(AlightingAwareInferenceBundle::readTree).toList())
            .toList();
        double[] baseline = array(root.get("baseline")).valueStream()
            .mapToDouble(AlightingAwareInferenceBundle::number)
            .toArray();
        return new NumericTreeEnsemble(
                integer(root.get("feature_count")),
                kind,
                baseline,
                iterations
        );
    }

    private static List<NumericTreeEnsemble.Node> readTree(JsonNode tree) {
        return array(tree).valueStream()
            .map(fields -> {
                require(fields.isArray() && fields.size() == 7, "노드 크기가 잘못됐다");
                return new NumericTreeEnsemble.Node(
                        integer(fields.get(0)),
                        number(fields.get(1)),
                        booleanValue(fields.get(2)),
                        integer(fields.get(3)),
                        integer(fields.get(4)),
                        number(fields.get(5)),
                        booleanValue(fields.get(6))
                );
            })
            .toList();
    }

    private static boolean hasSafeFileName(String name) {
        return !name.contains("/") && !name.contains("\\") && !name.equals("..");
    }

    private static boolean hasRequiredStatistics(JsonNode statistics) {
        return statistics.has("tables") && statistics.has("alighting") && statistics.has("route_metadata");
    }

    private static boolean isIntegerLabel(final double label) {
        return label >= Integer.MIN_VALUE && label <= Integer.MAX_VALUE && label == Math.rint(label);
    }

    private static JsonNode required(Map<String, JsonNode> files, String name) {
        JsonNode node = files.get(name);
        require(node != null && node.isObject(), "필수 파일이 없다: " + name);
        return node;
    }

    private static String orderDigest(JsonNode root, String name) {
        return digest(String.join("\n", texts(root.get(name))).getBytes(StandardCharsets.UTF_8));
    }

    private static String digest(byte[] content) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    private static List<String> texts(JsonNode node) {
        return array(node).valueStream()
            .map(value -> {
                require(value.isString(), "문자열 배열이 아니다");
                return value.asString();
            })
            .toList();
    }

    /** scikit-learn이 실수형으로 저장한 클래스 값 0.0과 1.0도 정수로 검증한다. */
    private static List<Integer> integers(JsonNode node) {
        return array(node).valueStream()
            .map(value -> {
                final double label = number(value);
                require(isIntegerLabel(label), "클래스 값이 정수가 아니다");
                return (int) label;
            })
            .toList();
    }

    private static JsonNode array(JsonNode node) {
        require(node != null && node.isArray(), "배열이 아니다");
        return node;
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        require(value != null && value.isString(), "문자열 필드가 아니다: " + field);
        return value.asString();
    }

    private static int integer(JsonNode value) {
        require(isInteger(value), "정수가 아니다");
        return value.intValue();
    }

    private static double number(JsonNode value) {
        require(isFiniteNumber(value), "유한한 숫자가 아니다");
        return value.doubleValue();
    }

    private static boolean bool(JsonNode node, String name) {
        return booleanValue(node.get(name));
    }

    private static boolean booleanValue(JsonNode value) {
        require(value != null && value.isBoolean(), "불리언 값이 아니다");
        return value.booleanValue();
    }

    private static void require(final boolean valid, String message) {
        if (!valid) {
            throw new IllegalArgumentException(message);
        }
    }

    private static boolean hasValidSettlementParameters(final double probability, JsonNode params) {
        return probability > 0 && probability < 1 && number(params.get("kappa")) > 0
            && number(params.get("r")) > 0;
    }

    private static boolean hasValidHolidaySubstitutions(
        List<String> substitutions,
        List<String> routes,
        JsonNode result
    ) {
        return new HashSet<>(substitutions).size() == substitutions.size() && routes.containsAll(substitutions)
            && substitutions.equals(holidayWeekendSubstitutions(result));
    }

    private static boolean isInteger(JsonNode value) {
        return value != null && value.isIntegralNumber() && value.canConvertToInt();
    }

    private static boolean isFiniteNumber(JsonNode value) {
        return value != null && value.isNumber() && Double.isFinite(value.doubleValue());
    }
}
