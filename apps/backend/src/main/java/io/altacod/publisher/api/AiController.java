package io.altacod.publisher.api;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.altacod.publisher.api.dto.AiInvokeRequest;
import io.altacod.publisher.api.dto.AiInvokeResponse;
import io.altacod.publisher.api.dto.AiPromptResponse;
import io.altacod.publisher.api.dto.AiPromptUpsertPayload;
import io.altacod.publisher.api.dto.AiRoutingPayload;
import io.altacod.publisher.api.dto.StudioAiRequest;
import io.altacod.publisher.ai.AiNetworkRoutingService;
import io.altacod.publisher.integration.IntegrationAiClient;
import io.altacod.publisher.security.SecurityUserPrincipal;
import io.altacod.publisher.web.ActiveWorkspace;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/ai")
public class AiController {

    private final AiPromptService aiPromptService;
    private final AiInvokeService aiInvokeService;
    private final IntegrationAiClient integrationAiClient;
    private final AiNetworkRoutingService aiNetworkRoutingService;
    private final ObjectMapper objectMapper;

    public AiController(
            AiPromptService aiPromptService,
            AiInvokeService aiInvokeService,
            IntegrationAiClient integrationAiClient,
            AiNetworkRoutingService aiNetworkRoutingService,
            ObjectMapper objectMapper
    ) {
        this.aiPromptService = aiPromptService;
        this.aiInvokeService = aiInvokeService;
        this.integrationAiClient = integrationAiClient;
        this.aiNetworkRoutingService = aiNetworkRoutingService;
        this.objectMapper = objectMapper;
    }

    @GetMapping("/prompts")
    public List<AiPromptResponse> listPrompts(@ActiveWorkspace Long workspaceId) {
        return aiPromptService.list(workspaceId);
    }

    @PutMapping("/prompts/{promptKey}")
    public AiPromptResponse upsertPrompt(
            @ActiveWorkspace Long workspaceId,
            @PathVariable String promptKey,
            @Valid @RequestBody AiPromptUpsertPayload payload
    ) {
        return aiPromptService.upsert(workspaceId, promptKey, payload);
    }

    @PostMapping("/invoke")
    public AiInvokeResponse invoke(
            @ActiveWorkspace Long workspaceId,
            @Valid @RequestBody AiInvokeRequest request
    ) {
        return aiInvokeService.invoke(workspaceId, request);
    }

    @PostMapping("/studio/invoke")
    public AiInvokeResponse studioInvoke(
            @ActiveWorkspace Long workspaceId,
            @AuthenticationPrincipal SecurityUserPrincipal principal,
            @Valid @RequestBody StudioAiRequest request
    ) {
        if (request.networkName() != null && !request.networkName().isBlank()) {
            String name = request.networkName().trim();
            String type = request.requestType() == null || request.requestType().isBlank()
                    ? "chat" : request.requestType().trim();
            if (studioModels(workspaceId).stream().noneMatch(
                    model -> model.name().equals(name) && model.networkType().equals(type))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Выбранная модель недоступна для этой задачи. Измените выбор в профиле.");
            }
        }
        return aiInvokeService.studioInvoke(workspaceId, principal.getId(), request);
    }

    @GetMapping(value = "/admin/available-networks", produces = MediaType.APPLICATION_JSON_VALUE)
    @PreAuthorize("hasRole('ADMIN')")
    public String adminAvailableNetworks() {
        return integrationAiClient.fetchAvailableNetworksJson();
    }

    @GetMapping("/studio/models")
    public List<StudioModel> studioModels(@ActiveWorkspace Long workspaceId) {
        String raw = integrationAiClient.fetchAvailableNetworksJson();
        try {
            JsonNode data = objectMapper.readTree(raw);
            if (data != null && data.isTextual()) {
                data = objectMapper.readTree(data.asText());
            }
            if (data != null && data.isArray()) {
                List<StudioModel> models = new ArrayList<>();
                for (JsonNode row : data) {
                    String name = row.path("name").asText("");
                    String type = row.path("networkType").asText("");
                    if (!name.isBlank() && name.length() <= 128 && !type.isBlank()) {
                        models.add(new StudioModel(name, row.path("displayName").asText(name),
                                type, row.path("modelName").asText("")));
                    }
                }
                return models;
            }
        } catch (JsonProcessingException ignored) {
            // Keep malformed upstream data separate from a successful empty catalog.
        }
        throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Invalid AI model catalog");
    }

    public record StudioModel(String name, String displayName, String networkType, String modelName) {}

    @GetMapping("/admin/routing")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<String, List<String>> adminGetRouting() {
        return aiNetworkRoutingService.getRouting();
    }

    @PutMapping("/admin/routing")
    @PreAuthorize("hasRole('ADMIN')")
    public void adminPutRouting(@RequestBody(required = false) AiRoutingPayload payload) {
        if (payload == null || payload.routing() == null) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.BAD_REQUEST, "routing required"
            );
        }
        aiNetworkRoutingService.saveRouting(payload.routing());
    }
}
