import { View } from 'react-native';

import { badgeStyles } from '@/components/domain/CategoryBadge';
import { ThemedText } from '@/components/themed-text';
import { useT } from '@/i18n';
import { color, statusColor } from '@/theme/tokens';

export interface StatusBadgeProps {
  purchased: boolean;
}

export function StatusBadge({ purchased }: StatusBadgeProps) {
  const t = useT();
  const status = statusColor[purchased ? 'purchased' : 'candidate'];
  return (
    <View style={[badgeStyles.badge, { backgroundColor: status.badgeBg }]}>
      {/* 候補の `statusColor.text` は淡い琥珀の上で 4.5:1 に届かない */}
      <ThemedText style={[badgeStyles.text, { color: purchased ? status.text : color.candidateTextOnSoft }]}>
        {t(status.labelKey)}
      </ThemedText>
    </View>
  );
}
