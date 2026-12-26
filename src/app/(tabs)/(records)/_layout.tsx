import { Tabs } from 'expo-router';

/** 記録タブの中の 3 つの面。下のバーは外側の (tabs) だけが描く。面の切り替えは各面の一番上の `RecordsHeader` */
export default function RecordsLayout() {
  return (
    <Tabs tabBar={() => null} backBehavior="none" screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="history" />
      <Tabs.Screen name="calendar" />
      <Tabs.Screen name="analytics" />
    </Tabs>
  );
}
