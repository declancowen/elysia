import { T, Var, useGT } from "gt-react-native";
import { View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { SettingsScreen } from "../settings/components/SettingsScreen";

export function ElysiaUsageRouteScreen() {
  const gt = useGT();
  return (
    <SettingsScreen title={gt("Compression savings")}>
      <ScreenScrollView contentContainerClassName="gap-4 p-5">
        <Text className="text-lg font-t3-bold">
          <T>
            Your <Var>Elysia</Var> savings
          </T>
        </Text>
        <Text className="text-sm text-foreground-muted">
          <T>
            View your savings any time. Type <Var>/elysia-compression stats</Var> inside{" "}
            <Var>Claude Code</Var>.
          </T>
        </Text>
        <View className="gap-2 rounded-xl bg-card p-4">
          <Text className="font-t3-bold">
            <T>Compression dashboard</T>
          </Text>
          <Text selectable className="text-sm">
            localhost:8787/dashboard
          </Text>
          <Text className="text-sm text-foreground-muted">
            <T>
              Open this address in a browser on the computer running <Var>Elysia</Var>. Its Savings
              page shows the active dashboard address if the port differs.
            </T>
          </Text>
        </View>
      </ScreenScrollView>
    </SettingsScreen>
  );
}
