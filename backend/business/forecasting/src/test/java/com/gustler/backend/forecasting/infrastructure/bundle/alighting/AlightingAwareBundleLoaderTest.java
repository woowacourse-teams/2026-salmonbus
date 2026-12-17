package com.gustler.backend.forecasting.infrastructure.bundle.alighting;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.SoftAssertions.assertSoftly;

import com.gustler.backend.forecasting.api.model.InspectModelBundle;
import com.gustler.backend.forecasting.domain.model.Sha256;
import com.gustler.backend.forecasting.domain.model.alighting.AlightingAwareSeatPredictor;
import com.gustler.backend.forecasting.infrastructure.bundle.FileModelBundleInspector;
import com.gustler.backend.forecasting.infrastructure.bundle.FileModelBundleLoader;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** 작은 합성 모델로 파일 손상과 계약 혼용을 검사한다. 실제 모델 대조는 verifyAlightingAwareParity에서 한다. */
class AlightingAwareBundleLoaderTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final List<String> ROUTES = List.of(
            "3330",
            "1650",
            "9007",
            "9300",
            "6011",
            "3000",
            "5600",
            "3500"
    );
    private static final List<String> RESEARCH_ROUTES = Stream.concat(ROUTES.stream(), Stream.of(
            "1101",
            "1150",
            "1151",
            "1500-2",
            "3100",
            "4000",
            "6003",
            "6801",
            "7007-1",
            "8100",
            "9000",
            "G8110"
    ))
        .toList();

    @Test
    void 시간_확장_검증은_모든_시간대와_동일한_후보_및_코드가_필요하다() {
        String digest = "a".repeat(64);
        String code = "b".repeat(40);
        ObjectNode report = JSON.createObjectNode();
        report.put("bundle_manifest_sha256", digest);
        report.put("verification_code_sha", code);
        ArrayNode rows = report.putArray("extended_hours");
        for (String cell : List.of(
                "work-morning",
                "work-day",
                "work-evening",
                "work-night",
                "weekend-day",
                "weekend-night",
                "holiday-day",
                "holiday-night"
        )) {
            rows.addObject().put("route", "3330").put("cell", cell).put("published", 2).put("settled", 1);
        }
        AlightingAwareInferenceBundle.verifyExtended(
                report,
                digest,
                code,
                List.of("3330"),
                List.of()
        );

        assertThatThrownBy(() -> AlightingAwareInferenceBundle.verifyExtended(
                report,
                "c".repeat(64),
                code,
                List.of("3330"),
                List.of()
        )).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.verifyExtended(
                report,
                digest,
                "d".repeat(40),
                List.of("3330"),
                List.of()
        )).isInstanceOf(IllegalArgumentException.class);

        rows.remove(rows.size() - 1);
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.verifyExtended(
                report,
                digest,
                code,
                List.of("3330"),
                List.of()
        )).isInstanceOf(IllegalArgumentException.class);

        rows.remove(rows.size() - 1);
        report.putArray("holiday_weekend_substitution_routes").add("3330");
        AlightingAwareInferenceBundle.verifyExtended(
                report,
                digest,
                code,
                List.of("3330"),
                List.of("3330")
        );
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.verifyExtended(
                report,
                digest,
                code,
                List.of("3330"),
                List.of()
        )).isInstanceOf(IllegalArgumentException.class);
        rows.remove(rows.size() - 1);
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.verifyExtended(
                report,
                digest,
                code,
                List.of("3330"),
                List.of("3330")
        )).isInstanceOf(IllegalArgumentException.class);
    }

    @TempDir
    Path directory;

    @Test
    void 구_좌석분포_번들은_실행_대상으로_적재하지_않는다() throws Exception {
        Files.writeString(directory.resolve("manifest.json"), "{\"bundleSchemaVersion\":\"a18-live-bundle-v2\"}");
        org.assertj.core.api.Assertions.assertThatThrownBy(() ->
            new FileModelBundleLoader()
                .filesUnder(directory.toString()).load())
            .hasMessageContaining("지원이 종료된 좌석분포");
    }

    @Test
    void 기동_점검도_새_모델_로더와_같은_번들_신원을_사용한다() throws Exception {
        fixture();
        servingFixture((1.3 + 10) / 3);
        InspectModelBundle.Inspection inspected = new FileModelBundleInspector()
            .inspect(directory.toString());
        assertSoftly(softly -> {
            softly.assertThat(inspected.releaseId()).isEqualTo("test-alighting");
            softly.assertThat(inspected.routes()).containsExactlyElementsOf(ROUTES);
        });
    }

    @Test
    void 입력_판본이_문자열이_아니면_원본_판본으로_취급하지_않는다() throws Exception {
        // given
        fixture();
        Path path = directory.resolve("manifest.json");
        ObjectNode manifest = (ObjectNode) JSON.readTree(Files.readAllBytes(path));
        manifest.putObject("input_profile");
        Files.writeString(path, JSON.writeValueAsString(manifest));

        // then
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.load(directory))
            .isInstanceOf(IllegalArgumentException.class);
    }

    @ParameterizedTest
    @ValueSource(strings = {"manifest.json", "feature-contract.json", "statistics-3330.json"})
    void 폐기된_입력_판본은_어느_파일에_있어도_거절한다(String file) throws Exception {
        // given
        fixture();
        Path path = directory.resolve(file);
        ObjectNode document = (ObjectNode) JSON.readTree(Files.readAllBytes(path));
        document.put("input_profile", "les-confirmed-closure-v2");
        Files.writeString(path, JSON.writeValueAsString(document));
        if (!file.equals("manifest.json")) {
            manifest();
        }

        // then
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.load(directory))
            .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void 폐기된_이름의_번들은_적재하지_않는다() throws Exception {
        fixture();
        try (Stream<Path> paths = Files.list(directory)) {
            for (Path path : paths.filter(p -> !p.getFileName().toString().equals("manifest.json")).toList()) {
                Files.writeString(path, Files.readString(path).replace("\"alighting-", "\"les-"));
            }
        }
        manifest();
        Path manifest = directory.resolve("manifest.json");
        Files.writeString(manifest, Files.readString(manifest).replace("\"alighting-", "\"les-"));

        assertThatThrownBy(() -> AlightingAwareInferenceBundle.load(directory))
            .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void 좌석과_확률_모델을_독립적으로_적재한다() throws Exception {
        fixture();
        AlightingAwareInferenceBundle loaded = AlightingAwareInferenceBundle.load(directory);
        AlightingAwareSeatPredictor.Prediction prediction = loaded.predictor().predict(new double[88], new double[80]);
        assertSoftly(softly -> {
            softly.assertThat(prediction.afterAlightingSeats()).isCloseTo((1.3 + 10) / 3,
                org.assertj.core.data.Offset.offset(1e-14));
            softly.assertThat(prediction.departureFullProbability()).isEqualTo(0.5);
            softly.assertThat(loaded.statistics("3330").get("min_per_stop").doubleValue()).isEqualTo(1);
        });
    }

    @Test
    void 변경된_모델_파일을_거부한다() throws Exception {
        fixture();
        Files.writeString(directory.resolve("base.json"), "{}");
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.load(directory)).hasMessageContaining("해시");
    }

    @Test
    void 해시가_갱신돼도_입력_순서_변경을_거부한다() throws Exception {
        fixture();
        JsonNode contract = JSON.readTree(Files.readAllBytes(directory.resolve("feature-contract.json")));
        String changed = JSON.writeValueAsString(contract).replace("\"intercept\",\"morning\"",
            "\"morning\",\"intercept\"");
        assertThat(changed).isNotEqualTo(JSON.writeValueAsString(contract));
        Files.writeString(directory.resolve("feature-contract.json"), changed);
        manifest();
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.load(directory)).hasMessageContaining("순서");
    }

    @Test
    void 누락된_통계와_다른_목표를_거부한다() throws Exception {
        fixture();
        Files.delete(directory.resolve("statistics-3330.json"));
        manifest();
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.load(directory)).hasMessageContaining("필수 파일");
        fixture();
        Files.writeString(directory.resolve("constants.json"),
            "{\"target\":\"arrive\",\"classes\":[0,1,2],\"middle\":1.3}");
        manifest();
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.load(directory)).hasMessageContaining("목표");
    }

    @Test
    void 운영_로더는_미검증_번들을_거부한다() throws Exception {
        fixture();
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.loadForServing(directory)).hasMessageContaining("serving_ready");
    }

    @Test
    void 연구용_번들은_선언된_20개_노선의_통계를_적재한다() throws Exception {
        // given
        fixture(RESEARCH_ROUTES);

        // when
        AlightingAwareInferenceBundle bundle = AlightingAwareInferenceBundle.load(directory);

        // then
        assertSoftly(softly -> {
            softly.assertThat(bundle.routes()).containsExactlyElementsOf(RESEARCH_ROUTES);
            softly.assertThat(bundle.statistics("G8110").get("route").stringValue()).isEqualTo("G8110");
        });
    }

    @Test
    void 연구_노선_확장이_운영_허용_범위를_넓히지_않는다() throws Exception {
        // given
        fixture(RESEARCH_ROUTES);
        servingFixture((1.3 + 10) / 3);

        // then
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.loadForServing(directory))
            .hasMessageContaining("8개 노선의 통계");
    }

    @ParameterizedTest
    @MethodSource("invalidResearchRoutes")
    void 비어_있거나_중복되거나_잘못된_연구_노선을_거부한다(List<String> routes) throws Exception {
        // given
        fixture();
        Files.writeString(directory.resolve("statistics-manifest.json"),
            JSON.writeValueAsString(Map.of(
                    "schema",
                    "alighting-statistics-v1",
                    "routes",
                    routes,
                    "holiday_dates",
                    List.of()
            )));
        manifest();

        // then
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.load(directory)).hasMessageContaining("노선 목록");
    }

    private static Stream<List<String>> invalidResearchRoutes() {
        return Stream.of(List.of(), List.of("3330", "3330"), List.of("../3330"));
    }

    @Test
    void 활성화_표시만_바꿔_검증을_우회할_수_없다() throws Exception {
        fixture();
        String manifest = Files.readString(directory.resolve("manifest.json"));
        Files.writeString(directory.resolve("manifest.json"),
            manifest.replace("\"serving_ready\":false", "\"serving_ready\":true"));
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.loadForServing(directory)).hasMessageContaining("운영 적재 계약");
    }

    @Test
    void 내용이_같아도_심볼릭_링크를_거부한다() throws Exception {
        fixture();
        Path original = directory.resolve("base-original.json");
        Files.move(directory.resolve("base.json"), original);
        Files.createSymbolicLink(directory.resolve("base.json"), original);
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.load(directory)).hasMessageContaining("일반 파일");
    }

    @Test
    void 운영_적재는_원본에_묶인_증거와_기준_계산을_검사한다() throws Exception {
        fixture();
        servingFixture((1.3 + 10) / 3);
        assertThat(AlightingAwareInferenceBundle.loadForServing(directory).digest()).hasSize(64);
    }

    @Test
    void 성공_증거가_있어도_기준_계산_불일치를_거부한다() throws Exception {
        fixture();
        servingFixture(40);
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.loadForServing(directory)).hasMessageContaining("대조 예측");
    }

    @Test
    void 운영_시작_기준보다_미래_통계를_거부한다() throws Exception {
        fixture();
        servingFixture((1.3 + 10) / 3);
        JsonNode manifest = JSON.readTree(Files.readAllBytes(directory.resolve("manifest.json")));
        ((ObjectNode) manifest.get("runtime")).put("data_through", "2026-10-20T00:00:00Z");
        Files.writeString(directory.resolve("manifest.json"), JSON.writeValueAsString(manifest));
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.loadForServing(directory)).hasMessageContaining("모델 사용 시작 시각보다 나중의 통계");
    }

    @Test
    void 출시_식별자는_DB와_같이_팔십자까지만_허용한다() throws Exception {
        // given
        fixture();
        servingFixture((1.3 + 10) / 3);
        Path file = directory.resolve("manifest.json");
        ObjectNode manifest = (ObjectNode) JSON.readTree(Files.readAllBytes(file));
        ObjectNode runtime = (ObjectNode) manifest.get("runtime");
        runtime.put("release_id", "a".repeat(81));
        Files.writeString(file, JSON.writeValueAsString(manifest));

        // then
        assertThatThrownBy(
            () -> AlightingAwareInferenceBundle.loadForServing(directory)
        ).hasMessageContaining("릴리스 ID");

        // when
        runtime.put("release_id", "a".repeat(80));
        Files.writeString(file, JSON.writeValueAsString(manifest));

        // then
        assertThat(AlightingAwareInferenceBundle.loadForServing(directory)).isNotNull();
    }

    @Test
    void 외부에서_승인한_번들만_변환_전_검증을_인정한다() throws Exception {
        String approval = migratedFixture();
        var loaded = AlightingAwareInferenceBundle.loadForServing(directory, false, approval);
        assertThat(loaded.digest()).isEqualTo(fileDigest("manifest.json"));
    }

    @Test
    void 번들에_직접_적은_승인은_인정하지_않는다() throws Exception {
        String approval = migratedFixture();
        ObjectNode manifest = readObject("manifest.json");
        manifest.put("identifier_migration", approval);
        writeObject("manifest.json", manifest);

        assertThatThrownBy(() -> AlightingAwareInferenceBundle.loadForServing(directory))
            .hasMessageContaining("운영 적재 검증 근거");
    }

    @Test
    void 승인_후_통계와_관련_해시를_모두_바꾸면_거부한다() throws Exception {
        String approval = migratedFixture();
        String name = "statistics-3330.json";
        ObjectNode stats = readObject(name);
        stats.put("min_per_stop", 2);
        String changed = writeObject(name, stats);
        String sourceName = "verification-source-manifest.json";
        ObjectNode source = readObject(sourceName);
        ((ObjectNode) source.get("files")).put(name, changed);
        String sourceHash = writeObject(sourceName, source);
        ObjectNode manifest = readObject("manifest.json");
        ((ObjectNode) manifest.get("files")).put(name, changed).put(sourceName, sourceHash);
        ((ObjectNode) manifest.get("runtime")).put("source_manifest_sha256", sourceHash);
        writeObject("manifest.json", manifest);

        assertThatThrownBy(() -> AlightingAwareInferenceBundle.loadForServing(directory, false, approval))
            .hasMessageContaining("운영 적재 검증 근거");
    }

    @Test
    void 승인_후_검증_근거와_확인서를_교체하면_거부한다() throws Exception {
        String approval = migratedFixture();
        String evidence = "evidence-settlement.json";
        String receipt = "verification-settlement.json";
        String changed = writeObject(evidence, JSON.createObjectNode().put("changed", true));
        ObjectNode updated = readObject(receipt).put("evidence_sha256", changed);
        ObjectNode manifest = readObject("manifest.json");
        ((ObjectNode) manifest.get("files")).put(evidence, changed).put(receipt, writeObject(receipt, updated));
        writeObject("manifest.json", manifest);

        assertThatThrownBy(() -> AlightingAwareInferenceBundle.loadForServing(directory, false, approval))
            .hasMessageContaining("운영 적재 검증 근거");
    }

    @Test
    void 승인한_이전_원본과_확인서의_대상이_다르면_거부한다() throws Exception {
        migratedFixture();
        String unrelated = fileDigest("manifest.json") + ":" + Sha256.of("unrelated");
        assertThatThrownBy(() -> AlightingAwareInferenceBundle.loadForServing(directory, false, unrelated))
            .hasMessageContaining("운영 적재 검증 근거");
    }

    private String migratedFixture() throws Exception {
        fixture();
        servingFixture((1.3 + 10) / 3);
        String name = "verification-source-manifest.json";
        String previous = fileDigest(name);
        ObjectNode source = readObject(name).put("training_variant", "causal-alighting-donkey-routeband-v1");
        String current = writeObject(name, source);
        ObjectNode manifest = readObject("manifest.json");
        ((ObjectNode) manifest.get("files")).put(name, current);
        ((ObjectNode) manifest.get("runtime")).put("source_manifest_sha256", current);
        return writeObject("manifest.json", manifest) + ":" + previous;
    }

    private ObjectNode readObject(String name) throws Exception {
        return (ObjectNode) JSON.readTree(Files.readAllBytes(directory.resolve(name)));
    }

    private String writeObject(String name, ObjectNode node) throws Exception {
        Files.write(directory.resolve(name), JSON.writeValueAsBytes(node));
        return fileDigest(name);
    }

    private String fileDigest(String name) throws Exception {
        return Sha256.of(Files.readAllBytes(directory.resolve(name)));
    }

    private void servingFixture(final double seats) throws Exception {
        Map<String, Object> golden = Map.of(
                "seat_inputs",
                List.of(new double[88]),
                "probability_inputs",
                List.of(new double[80]),
                "expected_base",
                List.of(10),
                "expected_gate_probabilities",
                List.of(List.of(1.0 / 3, 1.0 / 3, 1.0 / 3)),
                "expected_seats",
                List.of(seats),
                "expected_departure_full",
                List.of(0.5)
        );
        Files.writeString(directory.resolve("golden.json"), JSON.writeValueAsString(golden));
        Files.writeString(directory.resolve("boundaries.json"), JSON.writeValueAsString(golden));
        manifest();
        byte[] source = Files.readAllBytes(directory.resolve("manifest.json"));
        String sourceHash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(source));
        Files.write(directory.resolve("verification-source-manifest.json"), source);
        for (String check : List.of(
                "feature_parity",
                "historical_replay",
                "settlement",
                "runtime_validation"
        )) {
            String evidence = "{\"syntheticFixture\":true}";
            Files.writeString(directory.resolve("evidence-" + check + ".json"), evidence);
            String hash = HexFormat.of()
                .formatHex(MessageDigest.getInstance("SHA-256").digest(evidence.getBytes(StandardCharsets.UTF_8)));
            Files.writeString(directory.resolve("verification-" + check + ".json"), JSON.writeValueAsString(Map.of(
                    "schema",
                    "alighting-serving-verification-v1",
                    "check",
                    check,
                    "status",
                    "PASS",
                    "verified_cases",
                    1,
                    "source_manifest_sha256",
                    sourceHash,
                    "feature_contract_version",
                    "alighting-online-v1",
                    "evidence_file",
                    "evidence-" + check + ".json",
                    "evidence_sha256",
                    hash
            )));
        }
        manifest();
        ObjectNode root = (ObjectNode) JSON.readTree(Files.readAllBytes(directory.resolve("manifest.json")));
        root.put("serving_ready", true);
        root.set("runtime",
            JSON.valueToTree(Map.of(
                    "release_id",
                    "test-alighting",
                    "feature_contract_version",
                    "alighting-online-v1",
                    "data_through",
                    "2026-10-21T00:00:00Z",
                    "source_manifest_sha256",
                    sourceHash,
                    "routes",
                    ROUTES,
                    "scope",
                    "weekday-rush-6-10-17-21-horizon-1-12"
            )));
        Files.writeString(directory.resolve("manifest.json"), JSON.writeValueAsString(root));
    }

    private void fixture() throws Exception {
        fixture(ROUTES);
    }

    private void fixture(List<String> routes) throws Exception {
        try (InputStream input = getClass().getResourceAsStream("/alighting/feature-contract.json")) {
            Files.write(directory.resolve("feature-contract.json"), input.readAllBytes());
        }
        Files.writeString(directory.resolve("constants.json"),
            "{\"target\":\"after\",\"classes\":[0,1,2],\"middle\":1.3}");
        model(
                "base",
                "regression",
                88,
                List.of(),
                List.of(10)
        );
        model(
                "gate",
                "multiclass",
                88,
                List.of(0, 1, 2),
                List.of(0, 0, 0)
        );
        model(
                "pool",
                "binary",
                80,
                List.of(0, 1),
                List.of(0)
        );
        Files.writeString(directory.resolve("statistics-manifest.json"),
            JSON.writeValueAsString(Map.of(
                    "schema",
                    "alighting-statistics-v1",
                    "routes",
                    routes,
                    "holiday_dates",
                    List.of()
            )));
        Files.writeString(directory.resolve("route-reference.json"),
            JSON.writeValueAsString(Map.of("routes", routes.stream().map(r -> Map.of("modelRoute", r)).toList())));
        for (String route : routes) {
            Files.writeString(directory.resolve("statistics-" + route + ".json"), JSON.writeValueAsString(Map.of(
                    "route",
                    route,
                    "min_per_stop",
                    1,
                    "tables",
                    Map.of(
                            "lam",
                            List.of(),
                            "lam_base",
                            List.of(),
                            "net_tab",
                            List.of(),
                            "full_tab",
                            List.of(),
                            "dep_tab",
                            List.of(),
                            "stop_net_base",
                            List.of(),
                            "target_band",
                            List.of()
                    ),
                    "alighting",
                    Map.of("stops",List.of()),
                    "route_metadata",
                    List.of(Map.of(
                            "order",
                            1,
                            "id",
                            "s1",
                            "name",
                            "정류장1",
                            "direction",
                            "UP",
                            "boardingAllowed",
                            true
                    )),
                    "events_known_through",
                    "2026-10-21T00:00:00Z",
                    "observations_through",
                    "2026-10-21T00:00:00Z"
            )));
        }
        manifest();
    }

    private void model(
        String name,
        String kind,
        final int size,
        List<Integer> classes,
        List<Integer> baseline
    )
        throws Exception {
        Map<String, Object> value = new LinkedHashMap<>();
        value.put("schema", "alighting-numeric-hgb-v1");
        value.put("kind", kind);
        value.put("classes", classes);
        value.put("feature_count", size);
        value.put("baseline", baseline);
        value.put("leaf_values_include_learning_rate", true);
        value.put("node_fields", List.of(
                "feature",
                "threshold",
                "missing_left",
                "left",
                "right",
                "value",
                "leaf"
        ));
        value.put("trees", List.of(baseline.stream().map(v -> List.of(List.of(
                0,
                0,
                false,
                0,
                0,
                0,
                true
        ))).toList()));
        Files.writeString(directory.resolve(name + ".json"), JSON.writeValueAsString(value));
    }

    private void manifest() throws Exception {
        Map<String, String> hashes = new LinkedHashMap<>();
        try (Stream<Path> stream = Files.list(directory)) {
            for (Path path : stream.filter(p -> !p.getFileName().toString().equals("manifest.json")).toList()) {
                hashes.put(path.getFileName().toString(),
                    HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(path))));
            }
        }
        Files.writeString(directory.resolve("manifest.json"), JSON.writeValueAsString(Map.of(
                "schema",
                "alighting-inference-bundle-v1",
                "model",
                "alighting-gate-base-and-pool",
                "serving_ready",
                false,
                "output_targets",
                List.of("after-alighting-estimated", "departure-zero"),
                "files",
                hashes
        )),
            StandardCharsets.UTF_8);
    }
}
