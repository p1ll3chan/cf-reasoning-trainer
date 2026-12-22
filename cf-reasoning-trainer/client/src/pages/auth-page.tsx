import { BRAND } from "@shared/brand";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { registerSchema as insertUserSchema } from "@shared/contracts";
import { useAuth } from "@/hooks/use-auth";
import { Link, Redirect } from "wouter";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2 } from "lucide-react";

// C7 D59: students and faculty have their own sign-in pages. Each page creates and signs in only its own kind
// of account; a correct password on the wrong page is refused with a pointer to the right page.
const PAGES = {
  student: { sub: "student sign in", login: "Sign in to practise and see your club's work.", register: "For students: practise, then join your club with its invite code.",
    side: "Your club's practice space", points: ["// daily Codeforces problems picked for your rating and weak topics", "// assignments and comments from your club's mentors", "// your journal and training timer stay private"],
    other: { href: "/faculty/auth", label: "Faculty or mentor? Use Faculty sign in" } },
  faculty: { sub: "faculty sign in", login: "Sign in to run your clubs and follow each student's progress.", register: "For faculty mentors: create a club, invite students, follow their progress.",
    side: "Run your club", points: ["// see who practised today and who needs a look", "// open any student's profile: rating, topics, assignments, sheets", "// assign problems, share sheets, answer coach requests"],
    other: { href: "/auth", label: "Student? Use Student sign in" } },
} as const;

export default function AuthPage({ kind = "student" }: { kind?: "student" | "faculty" }) {
  const page = PAGES[kind];
  const { user, isLoading, error, retry, loginMutation, registerMutation } = useAuth();
  const params = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  // Only same-site paths: "/x" but never "//host" or a full URL (open-redirect guard).
  const raw = params.get("next") ?? "";
  const next = raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\") ? raw : null;

  if (isLoading) return <p className="p-8" role="status">Loading your account…</p>;
  if (error) return <div className="space-y-3 p-8"><p role="alert">Unable to load your account.</p><Button onClick={() => void retry()}>Retry</Button></div>;

  // Sign-up starts onboarding (D52); sign-in returns to the page asked for, else the dashboard (D53).
  if (user) return <Redirect to={registerMutation.isSuccess ? (user.accountType === "faculty" ? "/clubs" : "/welcome") : next ?? "/dashboard"} />;

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* Left side - Form */}
      <div className="flex items-center justify-center p-8 bg-background">
        <div className="w-full max-w-md space-y-8">
          <div className="space-y-4">
            <h1 className="page-title">{BRAND.name}</h1>
            <p className="club-sub">{page.sub}</p>
          </div>

          <Tabs defaultValue={params.get("mode") === "register" ? "register" : "login"} className="w-full">
            <TabsList className="grid w-full grid-cols-2 mb-6">
              <TabsTrigger value="login" className="text-base">Login</TabsTrigger>
              <TabsTrigger value="register" className="text-base">Register</TabsTrigger>
            </TabsList>

            <TabsContent value="login">
              <Card className="shadow-hard-lg">
                <CardHeader>
                  <CardTitle>Welcome back</CardTitle>
                  <CardDescription>
                    {page.login}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <AuthForm
                    mode="login"
                    onSubmit={(data) => loginMutation.mutate({ ...data, as: kind })}
                    isLoading={loginMutation.isPending}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="register">
              <Card className="shadow-hard-lg">
                <CardHeader>
                  <CardTitle>Create an account</CardTitle>
                  <CardDescription>
                    {page.register}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <AuthForm
                    mode="register"
                    onSubmit={(data) => registerMutation.mutate({ ...data, accountType: kind })}
                    isLoading={registerMutation.isPending}
                  />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
          <p className="text-sm"><Link href={page.other.href} className="font-semibold text-primary underline-offset-4 hover:underline">{page.other.label}</Link></p>
        </div>
      </div>

      <div className="hidden flex-col justify-center border-l-[3px] border-foreground bg-foreground p-12 text-background lg:flex">
        <div className="max-w-md space-y-8">
          <h2 className="inline-block -rotate-[1.5deg] bg-primary px-4 py-2 text-4xl text-foreground shadow-[6px_6px_0_hsl(var(--background))]">{page.side}</h2>
          <ul className="space-y-3 font-mono text-sm leading-6">
            {page.points.map(p => <li key={p}>{p}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}

const loginSchema = z.object({
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

function AuthForm({
  mode,
  onSubmit,
  isLoading,
}: {
  mode: "login" | "register";
  onSubmit: (data: any) => void;
  isLoading: boolean;
}) {
  const isRegister = mode === "register";
  const form = useForm<any>({
    resolver: zodResolver(isRegister ? insertUserSchema : loginSchema),
    defaultValues: isRegister ? {
      username: "",
      password: "",
      name: "",
      email: "",
    } : {
      username: "",
      password: "",
    },
  });

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        {isRegister && (
          <>
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Full Name</FormLabel>
                  <FormControl>
                    <Input placeholder="John Doe" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input type="email" placeholder="john@example.com" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        )}
        <FormField
          control={form.control}
          name="username"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Username</FormLabel>
              <FormControl>
                <Input placeholder="coder123" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="password"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Password</FormLabel>
              <FormControl>
                <Input type="password" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {isRegister && <p className="text-xs text-muted-foreground">Use at least 12 characters for your password (maximum 72 UTF-8 bytes).</p>}
        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {mode === "login" ? "Sign In" : "Create Account"}
        </Button>
      </form>
    </Form>
  );
}

