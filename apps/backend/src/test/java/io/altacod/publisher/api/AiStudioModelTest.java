package io.altacod.publisher.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.altacod.publisher.api.dto.StudioAiRequest;
import io.altacod.publisher.integration.IntegrationAiClient;
import io.altacod.publisher.security.SecurityUserPrincipal;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AiStudioModelTest {
    @Test
    void exposesModelLabelsAndOnlyForwardsAnExplicitChoiceMatchingTheTask() {
        var integration = mock(IntegrationAiClient.class);
        var invoke = mock(AiInvokeService.class);
        var controller = new AiController(null, invoke, integration, null, new ObjectMapper());
        var principal = mock(SecurityUserPrincipal.class);
        when(principal.getId()).thenReturn(7L);
        when(integration.fetchAvailableNetworksJson()).thenReturn("""
                [{"name":"text-net","displayName":"Text","networkType":"chat","modelName":"text-v2"},
                 {"name":"image-net","networkType":"image_generation"}]
                """);

        assertThat(controller.studioModels(1L)).contains(
                new AiController.StudioModel("text-net", "Text", "chat", "text-v2"));
        var selected = new StudioAiRequest("chat", Map.of(), null, null, "text-net", null);
        controller.studioInvoke(1L, principal, selected);
        verify(invoke).studioInvoke(1L, 7L, selected);
        for (String badName : new String[]{"image-net", "unknown"}) {
            var invalid = new StudioAiRequest("chat", Map.of(), null, null, badName, null);
            assertThatThrownBy(() -> controller.studioInvoke(1L, principal, invalid))
                    .isInstanceOf(ResponseStatusException.class)
                    .hasMessageContaining("400");
        }
    }
}
